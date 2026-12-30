package conet

import com.sun.net.httpserver.{HttpExchange,HttpsExchange}
import java.nio.charset.StandardCharsets.UTF_8
import java.nio.file.{FileAlreadyExistsException,Files,LinkOption,StandardCopyOption}
import java.nio.file.attribute.{PosixFilePermission,PosixFilePermissions}
import java.security.{MessageDigest,SecureRandom}
import java.time.{Clock,Instant}
import java.util.Base64
import scala.util.control.NonFatal
import scala.jdk.CollectionConverters._

private[conet] final class AdminRequired(message:String) extends RuntimeException(message)

private[conet] final class AdminLogin(settings:Settings,clock:Clock=Clock.systemUTC()){
 private val config=settings.config.path("admin")
 private val tokenFile=settings.root.resolve(config.path("token_file").asText(".state/admin-token")).normalize
 private val sessionFile=settings.state.resolve("admin-sessions.json")
 private val secureCookie=config.path("secure_cookie").asBoolean(false)
 private val random=new SecureRandom()
 private val lifetime=7*24*60*60
 private val renewalInterval=24*60*60
 private val maxSessions=64
 private val cookieName="conet-admin-session"
 private val ownerOnly=Set(PosixFilePermission.OWNER_READ,PosixFilePermission.OWNER_WRITE)
 private val tokenDigest=loadToken()
 private val credentialId=encoded(tokenDigest)
 private var sessions=loadSessions()

 private def secret():String={
  val bytes=new Array[Byte](32)
  random.nextBytes(bytes)
  encoded(bytes)
 }
 private def encoded(bytes:Array[Byte]):String=Base64.getUrlEncoder.withoutPadding().encodeToString(bytes)
 private def sessionId(cookie:String):String=encoded(digest(cookie))
 private def digest(value:String):Array[Byte]=MessageDigest.getInstance("SHA-256").digest(value.getBytes(UTF_8))
 private def loadToken():Array[Byte]={
  if(!Files.exists(tokenFile)){
   Files.createDirectories(tokenFile.getParent)
   val temp=Files.createTempFile(tokenFile.getParent,".admin-token-",".tmp",
    PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")))
   try {
    Files.writeString(temp,secret()+"\n",UTF_8)
    try Files.createLink(tokenFile,temp) catch {case _:FileAlreadyExistsException=>()}
   }finally Files.deleteIfExists(temp)
  }
  require(Files.isRegularFile(tokenFile) && Files.getPosixFilePermissions(tokenFile).asScala.toSet.subsetOf(ownerOnly),
   "管理员 Token 文件须为仅所有者可读的普通文件")
  require(Files.size(tokenFile)<=1024,"管理员 Token 文件过大")
  val value=Files.readString(tokenFile,UTF_8).trim
  require(value.matches("[!-~]{32,256}"),"管理员 Token 须为 32–256 个可打印 ASCII 字符且不含空格")
  digest(value)
 }

 private def sessionCookie(exchange:HttpExchange):Option[String]=
  Option(exchange.getRequestHeaders.get("Cookie")).iterator.flatMap(_.iterator.asScala)
   .flatMap(_.split(';').iterator).map(_.trim).find(_.startsWith(cookieName+"="))
   .map(_.substring(cookieName.length+1)).filter(_.matches("[A-Za-z0-9_-]{43}"))

 private def setCookie(exchange:HttpExchange,value:String,age:Int):Unit={
  val secure=if(secureCookie||exchange.isInstanceOf[HttpsExchange])"; Secure"else ""
  exchange.getResponseHeaders.add("Set-Cookie",s"$cookieName=$value; Path=/; Max-Age=$age; HttpOnly; SameSite=Strict$secure")
 }

 private def loadSessions():Vector[(String,Instant)]={
  if(!Files.exists(sessionFile,LinkOption.NOFOLLOW_LINKS))return Vector.empty
  try {
   require(Files.isRegularFile(sessionFile,LinkOption.NOFOLLOW_LINKS) &&
    Files.getPosixFilePermissions(sessionFile).asScala.toSet.subsetOf(ownerOnly) &&
    Files.size(sessionFile)<=64*1024,"管理员会话文件无效")
   val saved=Support.read(sessionFile)
   if(saved.path("credential_id").asText!=credentialId)return Vector.empty
   val now=clock.instant()
   saved.path("sessions").fields.asScala.flatMap{entry=>
    val end=Instant.parse(entry.getValue.asText)
    Option.when(entry.getKey.matches("[A-Za-z0-9_-]{43}")&&now.isBefore(end))(entry.getKey->end)
   }.toVector.takeRight(maxSessions)
  }catch{case NonFatal(_)=>
   System.err.println("CoNet 管理员会话文件无法读取，需要重新登录")
   Vector.empty
  }
 }

 private def saveSessions(next:Vector[(String,Instant)]):Unit={
  val document=Support.obj.put("credential_id",credentialId)
  val entries=document.putObject("sessions")
  next.foreach{case(id,end)=>entries.put(id,end.toString)}
  val temp=Files.createTempFile(sessionFile.getParent,".admin-sessions-",".tmp",
   PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")))
  try{
   Support.write(temp,document)
   Files.move(temp,sessionFile,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING)
   sessions=next
  }finally Files.deleteIfExists(temp)
 }

 def authenticated(exchange:HttpExchange):Boolean=synchronized{
  val now=clock.instant()
  sessionCookie(exchange).exists{cookie=>
   val id=sessionId(cookie)
   sessions.find(_._1==id).exists { case(_,end)=>
    if(!now.isBefore(end))false
    else {
     if(!now.isBefore(end.minusSeconds(lifetime-renewalInterval))){
      try{
       val keep=sessions.filter{case(key,expiry)=>key!=id&&now.isBefore(expiry)}
       saveSessions(keep :+ (id->now.plusSeconds(lifetime)))
       setCookie(exchange,cookie,lifetime)
      }catch{case NonFatal(_)=>System.err.println("CoNet 管理员会话未能续期")}
     }
     true
    }
   }
  }
 }

 def requireAdmin(exchange:HttpExchange):Unit={
  if(!authenticated(exchange))throw new AdminRequired("请先登录 CoNet 管理员")
 }

 def login(exchange:HttpExchange,token:String):Unit=synchronized{
  if(token.length>256|| !MessageDigest.isEqual(digest(token),tokenDigest))
   throw new AdminRequired("管理员 Token 无效")
  val now=clock.instant()
  val previous=sessionCookie(exchange).map(sessionId)
  val keep=sessions.filter{case(id,end)=> !previous.contains(id)&&now.isBefore(end)}.takeRight(maxSessions-1)
  val cookie=secret()
  saveSessions(keep :+ (sessionId(cookie)->now.plusSeconds(lifetime)))
  setCookie(exchange,cookie,lifetime)
 }

 def logout(exchange:HttpExchange):Unit=synchronized{
  sessionCookie(exchange).map(sessionId).foreach{id=>
   val updated=sessions.filterNot(_._1==id)
   if(updated.size!=sessions.size)saveSessions(updated)
  }
  setCookie(exchange,"",0)
 }
}
