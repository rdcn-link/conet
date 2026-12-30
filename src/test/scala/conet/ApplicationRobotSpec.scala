package conet

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import java.nio.file.Files
import java.time.{Clock,Instant,ZoneId,ZoneOffset}
import org.scalatest.funsuite.AnyFunSuite
import scala.jdk.CollectionConverters._
import xstream.util.Json

class ApplicationRobotSpec extends AnyFunSuite {
 private def node(text:String)=Json.mapper.readTree(text)
 private def plan=node("""{
   "rationale":"统计公开观测表的缺测情况",
   "application":{"version":1,"title":"观测列质量","description":"检查数据表是否缺测","inputs":[],"variables":{},"result":{"decoder":"json","artifacts":[],"views":[{"type":"table","title":"质检","path":"/rows","columns":["field"]}]}},
   "job":{"name":"质量审核","steps":[
     {"id":"read","operator":"item_source@1.0","inputs":{},"params":{"uri":"context:/public/observations.csv","view":"records"}},
     {"id":"profile","operator":"quality@1.0","inputs":{"source":"read:result"},"params":{}},
     {"id":"receive","operator":"client_sink@1.0","inputs":{"result":"profile:result"},"params":{}}
   ]}
 }""")
 private val context=node("""{
    "items":[{"uri":"context:/public/observations.csv","bytes":42,"views":["bytes","records"]}],
    "operators":[{"name":"quality","version":"1.0","role":"transform","inputs":{"source":{"representations":["records"]}},"outputs":{"result":{"view":"bytes"}}}]
 }""")
 private class TestClock(var instantValue:Instant) extends Clock{
  override def instant()=instantValue
  override def getZone:ZoneId=ZoneOffset.UTC
  override def withZone(zone:ZoneId):Clock=Clock.fixed(instantValue,zone)
 }

 test("validates public URI and view, compatible port declarations, and returned result views"){
  val definition=ApplicationDeveloper.definition("robot-app-test",plan,context)
  ApplicationDeveloper.checkResult(definition,node("""{"rows":[{"field":"temperature"}]}"""))
  intercept[IllegalArgumentException]{ApplicationDeveloper.checkResult(definition,node("""{"rows":[{"different":"temperature"}]}"""))}
  val changed=plan
  val source=changed.path("job").path("steps").get(0).path("params").asInstanceOf[ObjectNode]
  source.put("uri","dacp://elsewhere:123/private.csv")
  intercept[IllegalArgumentException]{ApplicationDeveloper.definition("robot-app-test",changed,context)}
  source.put("uri","context:/public/observations.csv").put("view","bytes")
  intercept[IllegalArgumentException]{ApplicationDeveloper.definition("robot-app-test",changed,context)}
  source.put("view","records").put("sql","SELECT * FROM source")
  intercept[IllegalArgumentException]{ApplicationDeveloper.definition("robot-app-test",changed,context)}
  source.remove("sql")
  changed.path("job").path("steps").get(1).asInstanceOf[ObjectNode].put("operator","other@1.0")
  intercept[IllegalArgumentException]{ApplicationDeveloper.definition("robot-app-test",changed,context)}
 }

 test("schedules a round at three hours, keeps drafts private, and publishes only once after approval"){
  val start=Instant.parse("2026-11-18T00:00:00Z")
  val clock=new TestClock(start)
  val publishedApps=scala.collection.mutable.Map.empty[String,JsonNode]
  val dir=Files.createTempDirectory("app-robot")
  val cfg=Support.obj.put("enabled",true)
  def robot=new ApplicationRobot(dir,cfg,(id,_)=>ApplicationDeveloper.definition(id,plan,context)->"公开表质量",
   _=>Support.obj.put("state","succeeded"), n=>{
    val id=n.path("app_id").asText
    assert(!publishedApps.contains(id))
    val receipt=Support.obj.put("url",s"/apps/$id/").put("revision","test")
    publishedApps(id)=receipt;receipt
   },id=>publishedApps.get(id),()=>Support.arr(Vector.empty),clock)
  val run=robot
  try{
   run.start()
   clock.instantValue=start.plusSeconds(10799);run.tick()
   assert(run.status.path("records").isEmpty)
   clock.instantValue=start.plusSeconds(10800);run.tick()
   val limit=System.nanoTime()+java.util.concurrent.TimeUnit.SECONDS.toNanos(5)
   while(run.status.path("busy").asBoolean && System.nanoTime()<limit)Thread.sleep(10)
   assert(run.status.path("next_run_at").asText==start.plusSeconds(21600).toString)
   val row=run.status.path("records").get(0)
   assert(row.path("state").asText=="pending_review")
   assert(!row.has("application_yaml"))
   assert(publishedApps.isEmpty)
   val id=row.path("id").asText
   assert(run.get(id).path("smoke_test").path("state").asText=="succeeded")
   intercept[IllegalArgumentException]{run.approve(id,"")}
   assert(run.approve(id,"已检查工作流和测试结果").path("state").asText=="approved")
   run.approve(id,"再次请求")
   assert(publishedApps.size==1)
  }finally run.close()
  val restarted=robot
  try{
   val approved=restarted.status.path("records").elements.asScala.filter(_.path("state").asText=="approved").toVector
   assert(approved.size==1)
   assert(restarted.status.path("next_run_at").asText==start.plusSeconds(21600).toString)
  }finally restarted.close()
 }
}
