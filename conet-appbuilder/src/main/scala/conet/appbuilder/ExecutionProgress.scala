package conet.appbuilder

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import scala.jdk.CollectionConverters._
import xstream.util.Json

/** A Job-scoped view of counters and placement from one Union attempt. */
private[appbuilder] object ExecutionProgress {
 private val durationFields=Seq("preparation_duration_ms","execution_duration_ms")
 private val terminal=Set("succeeded","failed","cancelled","expired","interrupted")
 private val unionId="union"
 private val artifactSources=Set("item_source","client_sink")
 private val activeNodeStates=Set("running","ready_to_commit","committing","succeeded")
 private val acceptedNodeStates=activeNodeStates++Set("preparing","prepared")++terminal

 private def fields(source:JsonNode,keys:Seq[String]):ObjectNode={
  val out=Values.obj
  keys.foreach(k=>Option(source.get(k)).foreach(out.set[JsonNode](k,_)))
  out
 }
 private def values(n:JsonNode):Vector[JsonNode]=n.elements.asScala.toVector
 private def validCounter(n:JsonNode):Boolean=n.isIntegralNumber&&n.canConvertToLong&&n.asLong>=0

 /** The owned Flight status is authoritative. Add transport/placement observations from the local dashboard
  * only when both observations describe the same attempt.
  */
 def observed(status:JsonNode,detail:Option[JsonNode]):JsonNode={
  val out=Values.copy(status)
  detail.filter(d=>d.path("job_id")==status.path("job_id")&&d.path("attempt_id")==status.path("attempt_id")).foreach{d=>
   out.set[JsonNode]("steps",Values.array(values(d.path("steps")).map{s=>
    val step=fields(s,Seq("id","node","node_identity","operator","title","state"))
    step.set[JsonNode]("inputs",Values.array(values(s.path("inputs")).map(i=>fields(i,Seq("port","task","output_port")))));step
   }))
   val nodes=out.putObject("nodes")
   d.path("nodes").fields.asScala.foreach{entry=>
    val value=entry.getValue
    val node=fields(value,Seq("execution_id","state","steps","observed_at_ms","observation_error","preparation_duration_ms","prepared_at_ms","created_at_ms","execution_started_at_ms"))
    val ports=node.putObject("ports")
    value.path("ports").fields.asScala.foreach(p=>ports.set[JsonNode](p.getKey,fields(p.getValue,Seq("remote_payload_bytes","last_activity_ms"))))
    node.set[JsonNode]("execution_units",Values.array(values(value.path("execution_units")).map(u=>
     fields(u,Seq("id","mode","state","steps","runtime_name","runtime_version","runtime_executor")))))
    nodes.set[JsonNode](entry.getKey,node)
   }
   if(d.has("outputs"))out.set[JsonNode]("outputs",d.get("outputs"))
  }
  out
 }

 def retainPlacement(current:JsonNode,previous:JsonNode):JsonNode={
  if(current.has("nodes")|| !previous.has("nodes")|| !current.hasNonNull("attempt_id")||
   current.path("attempt_id")!=previous.path("attempt_id"))return current
  val out=Values.copy(current)
  val stepStates=values(current.path("steps")).map(s=>s.path("id").asText->s.path("state").asText).toMap
  out.set[JsonNode]("steps",Values.array(values(previous.path("steps")).map{s=>
   val step=Values.copy(s);stepStates.get(s.path("id").asText).foreach(step.put("state",_));step
  }))
  if(previous.has("outputs"))out.set[JsonNode]("outputs",previous.get("outputs"))
  val nodes=out.putObject("nodes")
  previous.path("nodes").fields.asScala.foreach(e=>
   nodes.set[JsonNode](e.getKey,Values.copy(e.getValue).put("observation_error",true)))
  out
 }

 def view(run:JsonNode,usesUnion:Boolean=true):JsonNode={
  val execution=run.path("execution");val runState=run.path("state").asText
  val unionState=execution.path("state").asText
  val out=fields(run,Seq("id","job_id","state","created_at","admitted_at","script_parsing_at","input_binding_at",
   "submission_started_at","started_at","result_processing_at","finished_at","updated_at","error"))
  val stage=if(run.has("result_processing_at"))"results"
   else if(!usesUnion && run.hasNonNull("job_id"))"execution"
   else unionState match {
    case "waiting_resources"|"preparing"|"prepared" =>"preparation"
    case "running"|"ready_to_commit"|"committing" =>"execution"
    case "succeeded" =>"results"
    case "failed"|"cancelled"|"expired" if execution.path("failure").path("phase").asText=="preparation" =>"preparation"
    case _ if run.hasNonNull("job_id") && (unionState.isEmpty || unionState=="queued") =>"preparation"
    case _ if run.hasNonNull("job_id") =>"execution"
    case _ if run.has("admitted_at") || run.has("submission_started_at") =>"planning"
    case _ =>"queued"
   }
  out.put("phase",stage).put("union_state",unionState).put("execution_target",if(usesUnion)"union"else"local")
  durationFields.foreach(k=>if(validCounter(execution.path(k)))out.set[JsonNode](k,execution.get(k)))
  Seq("attempt_id","retry_count","max_retries").foreach(k=>if(execution.has(k))out.set[JsonNode](k,execution.get(k)))
  val attempt=execution.path("attempt_id").asText
  val steps=values(execution.path("steps")).filter(s=>s.path("id").isTextual&&s.path("node_identity").isTextual)
  val byId=steps.map(s=>s.path("id").asText->s).toMap
  val stepLabels=run.path("definition").path("presentation").path("step_labels")
  def stepTitle(s:JsonNode):String={
   val id=s.path("id").asText
   s.path("title").asText(stepLabels.path(id).asText(id))
  }
  val counters=execution.path("nodes")
  val nodes=out.putArray("nodes")
  steps.groupBy(_.path("node_identity").asText).toVector.sortBy {case(id,rows)=>(rows.head.path("node").asText,id)}.foreach{case(id,rows)=>
   val observation=counters.path(id)
   val state=observation.path("state").asText(if(terminal(runState))"unknown"else"not_dispatched")
   val accepted=observation.path("execution_id").asText.nonEmpty||acceptedNodeStates(state)
   val started=observation.path("execution_started_at_ms").asLong>0||activeNodeStates(state)
   val prepared=observation.path("prepared_at_ms").asLong>0||state=="prepared"||started
   val utc=Seq("created_at_ms"->"accepted_at_ms","prepared_at_ms"->"prepared_at_ms","execution_started_at_ms"->"execution_started_at_ms")
   val target=nodes.addObject().put("id",id).put("address",rows.head.path("node").asText).put("state",state)
    .put("dispatch",if(started)"started"else if(accepted)"accepted"else if(terminal(runState))"unknown"else"pending")
    .put("prepared",prepared)
   utc.foreach{case(source,name)=>if(observation.path(source).asLong>0)target.set[JsonNode](name,observation.get(source))}
   if(observation.has("preparation_duration_ms"))target.set[JsonNode]("preparation_duration_ms",observation.get("preparation_duration_ms"))
   if(observation.path("observation_error").asBoolean)target.put("stale",true)
   target.set[JsonNode]("steps",Values.array(rows.map{s=>
    val row=fields(s,Seq("id","operator","state")).put("title",stepTitle(s))
    val operator=s.path("operator").asText
    row.put("artifact",operator.contains("@") && !artifactSources(operator.takeWhile(_!='@')))
   }))
   target.set[JsonNode]("units",Values.array(values(observation.path("execution_units")).map(u=>
    fields(u,Seq("id","mode","state","steps","runtime_name","runtime_version","runtime_executor")))))
  }
  val activity=stage match {
   case "planning" if run.hasNonNull("submission_started_at") => "planning"
   case "planning" if run.hasNonNull("input_binding_at") => "binding"
   case "planning" if run.hasNonNull("script_parsing_at") => "parsing"
   case "planning" => "admission"
   case "preparation" if unionState=="waiting_resources" => "resources"
   case "preparation" if !terminal(runState) && (unionState=="queued" || unionState.isEmpty) => "resources"
   case "preparation" if !terminal(runState) && values(nodes).exists(_.path("dispatch").asText=="pending") => "dispatching"
   case "preparation" => "preparing"
   case "execution" if Set("ready_to_commit","committing")(unionState) || execution.path("failure").path("phase").asText=="commit" => "committing"
   case "execution" => "running"
   case other => other
  }
  out.put("activity",activity)
  val edges=out.putArray("edges")
  def add(from:JsonNode,to:String,fromPort:String,toStep:String,toPort:String,
          metric:JsonNode,bytesField:String,timeField:String,finished:Boolean,stale:Boolean=false):Unit={
   val sourceStep=from.path("id").asText
   val sourceNode=from.path("node_identity").asText
   val edge=edges.addObject().put("id",s"$sourceNode/$sourceStep/$fromPort/$to/$toStep/$toPort")
    .put("from",sourceNode).put("to",to).put("source_step",sourceStep)
    .put("source_title",stepTitle(from)).put("source_port",fromPort)
    .put("target_step",toStep).put("target_title",byId.get(toStep).fold(toStep)(stepTitle))
    .put("target_port",toPort).put("completed",finished)
   if(stale)edge.put("stale",true)
   if(validCounter(metric.path(bytesField)))edge.set[JsonNode]("bytes",metric.get(bytesField))
   if(validCounter(metric.path(timeField)))edge.set[JsonNode]("last_activity_ms",metric.get(timeField))
  }
  steps.foreach{step=>
   val id=step.path("id").asText;val to=step.path("node_identity").asText
   values(step.path("inputs")).foreach{input=>byId.get(input.path("task").asText).foreach{from=>
    if(from.path("node_identity").asText!=to){
     val name=input.path("port").asText
     val observation=counters.path(to)
     val metric=observation.path("ports").path(s"$id/inputs/$name")
     add(from,to,input.path("output_port").asText("result"),id,name,metric,"remote_payload_bytes","last_activity_ms",
      runState=="succeeded" || step.path("state").asText=="succeeded",observation.path("observation_error").asBoolean)
    }
   }}
  }
  val results=values(execution.path("union_result_streams")).filter(_.path("attempt_id").asText==attempt)
   .map(m=>(m.path("source").asText,m.path("step").asText,m.path("port").asText)->m).toMap
  execution.path("outputs").fields.asScala.foreach{entry=>
   val output=entry.getValue
   byId.get(output.path("task").asText).foreach{from=>
    val port=output.path("port").asText("result")
    val metric=results.getOrElse((from.path("node_identity").asText,from.path("id").asText,port),Values.obj)
    add(from,unionId,port,"Union",entry.getKey,metric,"payload_bytes","observed_at_ms",run.has("result_processing_at")||runState=="succeeded")
   }
  }
  if(steps.isEmpty)out.set[JsonNode]("unplaced_steps",Values.array(values(execution.path("steps")).map(s=>fields(s,Seq("id","state")))))
  out
 }
}
