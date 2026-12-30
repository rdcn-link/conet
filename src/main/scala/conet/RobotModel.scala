package conet

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import conet.appbuilder.ProductMetadata
import java.net.URI
import java.net.http.{HttpClient,HttpRequest,HttpResponse}
import java.nio.file.{Files,Path}
import java.nio.charset.StandardCharsets.UTF_8
import java.time.Duration
import scala.jdk.CollectionConverters._
import xstream.util.Json

private[conet] object RobotModel {
 def repository(url:String):JsonNode={
  val u=URI.create(url);require(Set("http","https")(u.getScheme)&&u.getHost!=null&&u.getUserInfo==null,"算子仓库地址无效")
  val r=HttpClient.newBuilder.connectTimeout(Duration.ofSeconds(5)).build.send(HttpRequest.newBuilder(u).timeout(Duration.ofSeconds(20)).GET.build,HttpResponse.BodyHandlers.ofInputStream())
  val bytes=try r.body.readNBytes(8*1024*1024+1)finally r.body.close();require(r.statusCode==200&&bytes.length<=8*1024*1024,"无法读取完整算子目录");Json.mapper.readTree(bytes)
 }
 def propose(settings:Settings,cfg:JsonNode,context:ObjectNode,instructions:String,maxTokens:Int,task:String):JsonNode={
  val file=cfg.path("codex_config").asText(settings.config.path("appbuilder").path("page_generation").path("codex_config").asText)
  require(file.nonEmpty&&Files.isRegularFile(Path.of(file)),task+"尚未配置模型连接")
  val doc=org.tomlj.Toml.parse(Path.of(file));require(!doc.hasErrors,"模型连接配置无法读取")
  val provider=Option(doc.getTable("model_providers")).flatMap(t=>Option(t.getTable(doc.getString("model_provider")))).getOrElse(throw new IllegalArgumentException("模型提供方未配置"))
  require(Option(provider.getString("wire_api")).contains("responses"),"机器人需要 Responses API 连接")
  val token=Option(provider.getString("experimental_bearer_token")).filter(_.nonEmpty).orElse(Option(provider.getString("env_key")).flatMap(sys.env.get)).getOrElse(throw new IllegalArgumentException("模型连接凭据不可用"))
  val uri=URI.create(provider.getString("base_url").stripSuffix("/")+"/responses");require(Set("http","https")(uri.getScheme)&&uri.getHost!=null&&uri.getUserInfo==null,"模型连接地址无效")
  context.set[JsonNode]("planner",Support.obj.put("model",doc.getString("model")).put("instructions",instructions).put("instructions_sha256",ProductMetadata.digest(instructions.getBytes(UTF_8))).put("planned_at",Support.now))
  val body=Support.obj.put("model",doc.getString("model")).put("store",false).put("max_output_tokens",maxTokens).put("instructions",instructions)
  val content=ProductMetadata.sanitize(context).toString;require(content.length<=800000,"模型上下文超过输入上限")
  body.putArray("input").addObject().put("role","user").put("content",content)
  val request=HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(240)).header("Authorization","Bearer "+token).header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(body.toString)).build()
  val response=HttpClient.newBuilder.connectTimeout(Duration.ofSeconds(10)).build.send(request,HttpResponse.BodyHandlers.ofInputStream())
  val bytes=try response.body.readNBytes(1024*1024+1)finally response.body.close()
  require(response.statusCode==200,"模型规划请求失败（HTTP "+response.statusCode+"）");require(bytes.length<=1024*1024,"模型响应过大")
  val raw=Json.mapper.readTree(bytes)
  val text=raw.path("output").elements.asScala.filter(_.path("type").asText=="message").flatMap(_.path("content").elements.asScala).filter(_.path("type").asText=="output_text").map(_.path("text").asText).mkString.trim
  Json.mapper.readTree(text.stripPrefix("```json").stripPrefix("```").stripSuffix("```").trim)
 }
}
