package conet.appbuilder

import org.scalatest.funsuite.AnyFunSuite
import xstream.util.Json

class ExecutionProgressSpec extends AnyFunSuite {
 private val flight=Json.mapper.readTree("""{
  "job_id":"union-job","attempt_id":"try1","state":"running","preparation_duration_ms":2000,
  "steps":[{"id":"scan","state":"running"},{"id":"merge","state":"running"}],
  "union_result_streams":[
   {"source":"b","step":"merge","port":"result","attempt_id":"try0","payload_bytes":999},
   {"source":"b","step":"merge","port":"result","attempt_id":"try1","payload_bytes":7,"observed_at_ms":10}
  ]
 }""")
 private val detail=Json.mapper.readTree("""{
  "job_id":"union-job","attempt_id":"try1","state":"preparing","submitted_job_yaml":"private-job",
  "steps":[
   {"id":"scan","node":"node-1","node_identity":"a","operator":"item_source@1.0","state":"running","inputs":[{"uri":"private-uri"}]},
   {"id":"same","node":"node-2","node_identity":"b","operator":"local_transform@1.0","state":"running"},
   {"id":"merge","node":"node-2","node_identity":"b","operator":"merge@1.0","state":"running",
    "inputs":[{"port":"left","task":"scan","output_port":"result"},{"port":"right","task":"same","output_port":"result"}]}
  ],
  "nodes":{
   "a":{"state":"running","created_at_ms":10,"prepared_at_ms":20,"execution_started_at_ms":30,"ports":{"scan/outputs/result":{"remote_payload_bytes":200}}},
   "b":{"state":"running","ports":{"merge/inputs/left":{"payload_bytes":999,"remote_payload_bytes":58}}}
  },
  "outputs":{"report":{"task":"merge","port":"result"}}
 }""")
 private def view(execution:com.fasterxml.jackson.databind.JsonNode)={
  val run=Values.obj.put("id","app-run").put("job_id","union-job").put("state","running")
  run.set[com.fasterxml.jackson.databind.JsonNode]("execution",execution)
  ExecutionProgress.view(run)
 }

 test("projects one attempt, receiver-side payload and Union results without private dashboard fields"){
  val sampled=ExecutionProgress.observed(flight,Some(detail))
  assert(sampled.path("state").asText=="running")
  assert(!sampled.toString.contains("private-"))
  val progress=view(sampled)
  assert(progress.path("phase").asText=="execution")
  assert(progress.path("edges").size==2)
  assert(progress.path("edges").get(0).path("bytes").asLong==58)
  assert(progress.path("edges").get(1).path("to").asText=="union")
  assert(progress.path("edges").get(1).path("bytes").asLong==7)
  assert(!progress.path("nodes").get(0).path("steps").get(0).path("artifact").asBoolean)
  val first=progress.path("nodes").get(0)
  assert(first.path("prepared").asBoolean)
  assert(first.path("dispatch").asText=="started")
  assert(first.path("accepted_at_ms").asLong==10)
  assert(first.path("execution_started_at_ms").asLong==30)
 }

 test("shows the difference between a placement, a delivered subjob, and a prepared node"){
  val dashboard=Values.copy(detail)
  val nodes=dashboard.path("nodes").asInstanceOf[com.fasterxml.jackson.databind.node.ObjectNode]
  nodes.remove("a")
  nodes.putObject("b").put("state","preparing").put("created_at_ms",100)
  val projected=view(ExecutionProgress.observed(Values.copy(flight).put("state","preparing"),Some(dashboard)))
  assert(projected.path("activity").asText=="dispatching")
  val placed=projected.path("nodes").get(0)
  val delivered=projected.path("nodes").get(1)
  assert(placed.path("dispatch").asText=="pending" && !placed.has("accepted_at_ms"))
  assert(delivered.path("dispatch").asText=="accepted" && !delivered.path("prepared").asBoolean)
  assert(delivered.path("accepted_at_ms").asLong==100)
  nodes.putObject("a").put("state","prepared")
  val preparing=view(ExecutionProgress.observed(Values.copy(flight).put("state","preparing"),Some(dashboard)))
  assert(preparing.path("activity").asText=="preparing")
 }

 test("tracks script parsing, request submission and Union execution as distinct activities"){
  val run=Values.obj.put("state","queued")
  def activity(usesUnion:Boolean=true)=ExecutionProgress.view(run,usesUnion).path("activity").asText
  assert(activity()=="queued")
  run.put("admitted_at","2026-11-18T00:00:00Z")
  assert(activity()=="admission")
  run.put("script_parsing_at","2026-11-18T00:00:01Z")
  assert(activity()=="parsing")
  run.put("input_binding_at","2026-11-18T00:00:02Z")
  assert(activity()=="binding")
  run.put("submission_started_at","2026-11-18T00:00:03Z")
  assert(activity()=="planning")
  run.put("job_id","union-job").put("state","running")
  run.putObject("execution").put("state","waiting_resources")
  assert(activity()=="resources")
  assert(activity(usesUnion=false)=="running")
  run.putObject("execution").put("state","committing")
  assert(activity()=="committing")
  run.put("result_processing_at","2026-11-18T00:01:00Z")
  assert(activity()=="results")
 }

 test("keeps same-attempt placement on lost sampling and drops past attempts on retry"){
  val sampled=ExecutionProgress.observed(flight,Some(detail))
  val lost=view(ExecutionProgress.retainPlacement(flight,sampled))
  assert(lost.path("edges").get(0).path("bytes").asLong==58)
  assert(lost.path("edges").get(0).path("stale").asBoolean)
  val retry=Values.copy(flight).put("attempt_id","try2")
  val restored=view(ExecutionProgress.retainPlacement(ExecutionProgress.observed(retry,Some(detail)),sampled))
  assert(restored.path("edges").isEmpty)
 }
}
