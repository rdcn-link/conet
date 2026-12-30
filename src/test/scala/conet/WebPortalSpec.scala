package conet
import org.scalatest.funsuite.AnyFunSuite
import java.nio.file.Files
import java.net.{ServerSocket,URI}
import java.net.http.{HttpClient,HttpRequest,HttpResponse}
import xstream.util.Json
class WebPortalSpec extends AnyFunSuite {
 test("portal protects robot management and retains shared authoring, storage, and analysis routes") {
  val root=Files.createTempDirectory("conet-portal-http");val socket=new ServerSocket(0);val port=socket.getLocalPort;socket.close()
  Support.writeText(root.resolve("conet.yaml"),s"host: 127.0.0.1\nport: $port\ncases: []\ncenters: []\n")
  for(name<-Seq("products.html","products.js","products.css","product-robot.html","product-robot.js"))Support.writeText(root.resolve("web").resolve(name),Files.readString(java.nio.file.Path.of("web").resolve(name)))
  var web=new Web(new Settings(root));web.start();val http=HttpClient.newHttpClient()
  def restartWeb():Unit={web.close();web=new Web(new Settings(root));web.start()}
  val base=s"http://127.0.0.1:$port"
  def call(path:String,body:Option[String]=None,origin:String="",cookie:String="")={
   val b=HttpRequest.newBuilder(URI.create(base+path))
   if(origin.nonEmpty)b.header("Origin",origin)
   if(cookie.nonEmpty)b.header("Cookie",cookie)
   body.foreach(v=>b.header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(v)))
   http.send(b.build(),HttpResponse.BodyHandlers.ofString())
  }
  try{
   for(path<-Seq("/workspace","/workspace/","/appbuilder/assets/workspace.js","/appbuilder/assets/workspace.css","/appbuilder/assets/workspace.html"))assert(call(path).statusCode==404)
   for(path<-Seq("/analyses/","/analyses/example/run-1")){
    val page=call(path);assert(page.statusCode==200)
    assert(page.body.contains("analyses.css") && page.body.contains("analyses.js"))
    assert(!page.body.contains("application.css") && !page.body.contains("presentation.js"))
   }
   assert(call("/analyses/example/run-1",Some("{}")).statusCode==404)
   assert(call("/analyses/example/run-1/extra").statusCode==404)
   for(p<-Seq("/account/","/api/account","/api/admin/users"))assert(call(p).statusCode==404)
   assert(call("/api/account/login",Some("{}")).statusCode==404)
   assert(call("/api/appbuilder/apps").statusCode==200)
   for(p<-Seq("/api/workspaces","/api/workspaces/resources")){assert(call(p).statusCode==404);assert(call(p,Some("{}")).statusCode==404)}
   assert(call("/products/").body.contains("数据产品"))
   for(robot<-Seq("app-robot","product-robot")){
    val redirect=call(s"/$robot/")
    assert(redirect.statusCode==302 && redirect.headers.firstValue("Location").get==s"/admin/?next=%2F$robot%2F")
    assert(call(s"/api/$robot").statusCode==401)
   }
   assert(!Json.mapper.readTree(call("/api/admin/session").body).path("authenticated").asBoolean)
   assert(call("/api/admin/session",Some("""{"token":"incorrect"}""")).statusCode==401)
   val tokenFile=root.resolve(".state/admin-token")
   assert(Files.getPosixFilePermissions(tokenFile)==java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"))
   val token=Files.readString(tokenFile).trim
   val credentials=Some(Support.obj.put("token",token).toString)
   assert(call("/api/admin/session",credentials,origin="https://other.example").statusCode==403)
   val login=call("/api/admin/session",credentials,origin=base)
   assert(login.statusCode==200 && !login.body.contains(token))
   val setCookie=login.headers.firstValue("Set-Cookie").get
   assert(setCookie.contains("HttpOnly") && setCookie.contains("SameSite=Strict") && setCookie.contains("Max-Age=604800") && !setCookie.contains(token))
   val session=setCookie.takeWhile(_!=';')
   assert(call("/product-robot/",cookie=session).body.contains("产品加工机器人"))
   assert(call("/api/app-robot",cookie=session).statusCode==200)
   assert(!Json.mapper.readTree(call("/api/product-robot",cookie=session).body).path("enabled").asBoolean)
   assert(call("/api/product-robot/settings",Some("{\"enabled\":true}"),origin="https://other.example",cookie=session).statusCode==403)
   assert(call("/api/product-robot/settings",Some("{\"enabled\":true,\"extra\":1}"),cookie=session).statusCode==400)
   assert(call("/api/product-robot/settings",Some("{\"enabled\":false}"),cookie=session).statusCode==200)
   assert(call("/api/product-robot/run",Some("{\"job\":{}}"),cookie=session).statusCode==400)
   val sessionFile=root.resolve(".state/admin-sessions.json")
   val cookieValue=session.stripPrefix("conet-admin-session=")
   assert(Files.getPosixFilePermissions(sessionFile)==java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"))
   assert(!Files.readString(sessionFile).contains(cookieValue) && !Files.readString(sessionFile).contains(token))
   restartWeb()
   val resumed=call("/api/admin/session",cookie=session)
   assert(Json.mapper.readTree(resumed.body).path("authenticated").asBoolean)
   assert(resumed.headers.firstValue("Set-Cookie").isEmpty)
   val saved=Support.read(sessionFile)
   val entries=saved.path("sessions").asInstanceOf[com.fasterxml.jackson.databind.node.ObjectNode]
   val key=entries.fieldNames().next()
   entries.put(key,java.time.Instant.now().plusSeconds(2*24*60*60).toString)
   Support.atomic(sessionFile,saved)
   Files.setPosixFilePermissions(sessionFile,java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"))
   restartWeb()
   val renewed=call("/api/admin/session",cookie=session)
   assert(Json.mapper.readTree(renewed.body).path("authenticated").asBoolean)
   assert(renewed.headers.firstValue("Set-Cookie").get.startsWith(session+";"))
   assert(java.time.Instant.parse(Support.read(sessionFile).path("sessions").path(key).asText).isAfter(java.time.Instant.now().plusSeconds(6*24*60*60)))
   val logout=call("/api/admin/logout",Some("{}"),cookie=session)
   assert(logout.statusCode==200 && logout.headers.firstValue("Set-Cookie").get.contains("Max-Age=0"))
   assert(call("/api/app-robot",cookie=session).statusCode==401)
   restartWeb()
   assert(call("/api/app-robot",cookie=session).statusCode==401)
   val beforeRotation=call("/api/admin/session",credentials).headers.firstValue("Set-Cookie").get.takeWhile(_!=';')
   Files.writeString(tokenFile,java.util.UUID.randomUUID().toString+"\n")
   restartWeb()
   assert(call("/api/app-robot",cookie=beforeRotation).statusCode==401)
   assert(call("/api/products").body=="[]");assert(call("/api/analyses").body=="[]")
   assert(call("/api/storage/upload",Some("""{"path":"sample.txt","content_base64":"aGVsbG8="}""")).statusCode==201)
   assert(call("/api/storage/list",Some("{}")).body.contains("sample.txt"))
   assert(call("/api/storage/upload",Some("""{"path":"../outside","content_base64":"aA=="}""")).statusCode==400)
   assert(call("/api/storage/upload",Some("{}"),origin="https://other.example").statusCode==403)

  }finally web.close()
 }
}
