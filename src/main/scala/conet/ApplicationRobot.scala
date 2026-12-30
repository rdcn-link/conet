package conet

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import conet.appbuilder.Definition
import java.nio.file.{Files,Path}
import java.time.{Clock,Instant}
import java.util.UUID
import java.util.concurrent.{Executors,TimeUnit}
import scala.jdk.CollectionConverters._
import scala.util.control.NonFatal
import xstream.util.YamlDocument

private[conet] object ApplicationRobot {
 def owns(id:String):Boolean=id.startsWith("robot-app-")
}

private[conet] final class ApplicationRobot(
 directory:Path, cfg:JsonNode, generate:(String,JsonNode)=>(Definition,String),
 smoke:Definition=>JsonNode, publish:JsonNode=>JsonNode, published:String=>Option[JsonNode],
 existingApps:()=>JsonNode, clock:Clock=Clock.systemUTC()
) extends AutoCloseable {
 private val interval=cfg.path("interval_seconds").asLong(10800)
 require(interval>=60 && interval<=2592000,"应用开发间隔须为 60 秒至 30 天")
 private val schedulePath=directory.resolve("schedule.json")
 private val executor=Executors.newSingleThreadScheduledExecutor()
 private var busy=false
 private var started=false

 Files.createDirectories(directory)

 private def now:Instant=clock.instant()
 private def next(from:Instant):String=from.plusSeconds(interval).toString
 private val schedule=if(Files.isRegularFile(schedulePath))Support.copy(Support.read(schedulePath))
  else Support.obj.put("enabled",cfg.path("enabled").asBoolean(false)).put("next_run_at",next(now))
 if(schedule.path("interval_seconds").asLong(interval)!=interval){
  val last=Option(schedule.get("last_scheduled_at")).map(n=>Instant.parse(n.asText)).getOrElse(now)
  schedule.put("next_run_at",next(last))
 }
 schedule.put("interval_seconds",interval)
 Support.atomic(schedulePath,schedule)

 private def save(record:JsonNode):Unit=Support.atomic(recordPath(record.path("id").asText),record)
 private def recordPath(id:String):Path={
  require(id.matches("[a-f0-9]{32}"),"应用草稿编号无效"); directory.resolve(id+".json")
 }
 private def records:Vector[JsonNode]=Support.children(directory).filter(_.getFileName.toString.matches("[a-f0-9]{32}\\.json"))
  .map(Support.read).sortBy(_.path("created_at").asText).reverse
 private def overview(record:JsonNode):JsonNode={
  val row=Support.copy(record)
  row.remove(java.util.Arrays.asList("application_yaml","job_yaml","rationale","smoke_test","publication"))
  row
 }

 records.foreach { record =>
  val row=Support.copy(record)
  record.path("state").asText match{
   case "designing"|"testing"=>save(row.put("state","interrupted").put("error","服务重启，本轮开发已中断"))
   case "publishing"=>published(row.path("app_id").asText) match {
    case Some(document)=>completePublication(row,document)
    case None=>save(row.put("state","pending_review"))
   }
   case _=>()
  }
 }

 def start():Unit=synchronized{
  if(!started){
   executor.scheduleWithFixedDelay(()=>tick(),5,15,TimeUnit.SECONDS)
   started=true
  }
 }

 private[conet] def tick():Unit=try synchronized{
  if(schedule.path("enabled").asBoolean && !now.isBefore(Instant.parse(schedule.path("next_run_at").asText)) &&
    !busy && pendingCount<10) enqueue(scheduled=true)
 }catch{case NonFatal(e)=>System.err.println("Application robot scheduling failed: "+e.getClass.getSimpleName)}

 private def pendingCount:Int=records.count(r=>Set("pending_review","publishing")(r.path("state").asText))

 def status:JsonNode=synchronized{
  val result=Support.copy(schedule).put("busy",busy).put("pending",pendingCount)
  result.set[JsonNode]("records",Support.arr(records.take(100).map(overview)))
  result
 }

 def enable(enabled:Boolean):JsonNode=synchronized{
  if(enabled && !schedule.path("enabled").asBoolean) schedule.put("next_run_at",next(now))
  schedule.put("enabled",enabled);Support.atomic(schedulePath,schedule);status
 }

 def get(id:String):JsonNode=synchronized{
  val path=recordPath(id);require(Files.isRegularFile(path),"应用草稿不存在");Support.read(path)
 }

 def trigger():JsonNode=synchronized{
  require(!busy,"机器人正在开发应用")
  require(pendingCount<10,"待审批应用已达 10 个，请先审核")
  enqueue(scheduled=false)
 }

 private def enqueue(scheduled:Boolean):JsonNode={
  val id=UUID.randomUUID.toString.replace("-","")
  val row=Support.obj.put("id",id).put("app_id","robot-app-"+id).put("created_at",now.toString).put("state","designing")
  save(row)
  try{
   if(scheduled){
    val startedAt=now
    schedule.put("last_scheduled_at",startedAt.toString).put("next_run_at",next(startedAt))
    Support.atomic(schedulePath,schedule)
   }
   busy=true
   executor.execute(()=>develop(row))
   overview(row)
  }catch{case NonFatal(e)=>busy=false;save(row.put("state","interrupted").put("error","未能启动本轮开发"));throw e}
 }

 private def develop(record:ObjectNode):Unit={
  try{
   val recent=synchronized{records.filter(_.has("title")).take(20)}
   val apps=existingApps().elements.asScala.take(70).toVector
   val context=Support.arr((apps++recent).map(r=>Support.obj.put("title",r.path("title").asText.take(100)).put("description",r.path("description").asText.take(300))))
   val (definition,rationale)=generate(record.path("app_id").asText,context)
   record.put("title",definition.config.path("title").asText).put("description",definition.config.path("description").asText)
    .put("rationale",rationale).put("application_yaml",YamlDocument.dump(definition.config)).put("job_yaml",definition.jobYaml).put("state","testing")
   synchronized{save(record)}
   val tested=smoke(definition)
   record.set[JsonNode]("smoke_test",tested)
   record.put("state","pending_review")
  }catch{
   case e:NoApplication=>record.put("state","skipped").put("error",e.getMessage)
   case _:InterruptedException=>record.put("state","interrupted").put("error","应用开发已中断")
   case NonFatal(e)=>
    record.put("state","failed").put("error",e match{
     case ex:IllegalArgumentException=>Option(ex.getMessage).getOrElse("应用草稿无效").take(1800)
     case _=>"应用开发失败，请查看服务端日志"
    })
    System.err.println("Application robot draft failed: "+record.path("id").asText+" "+e.getClass.getSimpleName)
    e.printStackTrace(System.err)
  }finally synchronized{try save(record.put("finished_at",now.toString))finally busy=false}
 }

 private def reviewNote(reason:String):Unit=require(reason.trim.nonEmpty && reason.length<=2000,"请填写不超过 2000 字的审批意见")

 private def completePublication(row:ObjectNode,document:JsonNode):JsonNode={
  val receipt=Support.obj.put("url",document.path("url").asText).put("revision",document.path("revision").asText)
  row.set[JsonNode]("publication",receipt)
  save(row.put("state","approved"))
  row
 }

 def approve(id:String,note:String):JsonNode=synchronized{
  val row=Support.copy(get(id));val appId=row.path("app_id").asText
  row.path("state").asText match{
   case "approved"=>row
   case "publishing"=>published(appId) match{
    case Some(document)=>completePublication(row,document)
    case None=>publishReview(row,note)
   }
   case "pending_review"=>publishReview(row,note)
   case _=>throw new IllegalArgumentException("只有通过试跑、待审核的应用可以批准")
  }
 }

 private def publishReview(row:ObjectNode,note:String):JsonNode={
  reviewNote(note)
  save(row.put("state","publishing").put("review_note",note.trim).put("reviewed_at",now.toString))
  try completePublication(row,publish(row))
  catch{
   case NonFatal(e)=>
    if(published(row.path("app_id").asText).isEmpty)save(row.put("state","pending_review"))
    throw e
  }
 }

 def reject(id:String,note:String):JsonNode=synchronized{
  reviewNote(note)
  val row=Support.copy(get(id))
  require(row.path("state").asText=="pending_review","只有待审核的应用可以退回")
  save(row.put("state","rejected").put("review_note",note.trim).put("reviewed_at",now.toString));row
 }

 def close():Unit={executor.shutdownNow();executor.awaitTermination(5,TimeUnit.SECONDS)}
}
