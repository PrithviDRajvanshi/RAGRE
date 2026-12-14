import express from "express";
import cors from "cors";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pool } from "../db/connection.js";
import { PostgresBenchmarkRepository } from "../db/benchmark-repository.js";
import { DenseRetriever } from "../retrieval/dense-retriever.js";
import { LocalEmbeddingProvider } from "../embeddings/local.js";
import { runBenchmark, loadScifactInputs } from "../evaluation/benchmark.js";
import { compare } from "../experiments/comparison.js";
import type { ComparableExperiment } from "../experiments/comparison.js";
import { experimentRequestSchema, resultsQuerySchema } from "./schemas.js";

const app=express(); const repository=new PostgresBenchmarkRepository(); let activeRun=false;
const demoMode = process.env.DEMO_MODE?.toLowerCase() === "true";
const corsOrigins = (process.env.CORS_ORIGIN ?? "").split(",").map((origin) => origin.trim()).filter(Boolean);
app.use(cors({ origin: (origin, callback) => callback(null, !origin || corsOrigins.length === 0 || corsOrigins.includes(origin)) })); app.use(express.json({limit:"32kb"}));
app.use((req,res,next)=>{const requestId=randomUUID(); res.locals.requestId=requestId; res.setHeader("X-Request-Id",requestId); next();});
function ok(res:express.Response,data:unknown,status=200){return res.status(status).json({data,error:null,meta:{requestId:res.locals.requestId}});}
function fail(res:express.Response,status:number,code:string,message:string){return res.status(status).json({data:null,error:{code,message},meta:{requestId:res.locals.requestId}});}
function internal(res:express.Response){return fail(res,500,"INTERNAL","An internal error occurred.");}
app.get("/api/v1/config",(_req,res)=>res.json({demoMode}));
app.get("/api/v1/models",async(_req,res)=>{try{const r=await pool.query<{model:string}>(`SELECT model FROM doc_embeddings GROUP BY model HAVING count(DISTINCT doc_id)=(SELECT count(*) FROM documents) ORDER BY model`);return ok(res,r.rows.map(x=>x.model));}catch{return internal(res);}});
app.post("/api/v1/experiments",async(req,res)=>{
 if(demoMode)return res.status(403).json({code:"DEMO_READ_ONLY"});
 const parsed=experimentRequestSchema.safeParse(req.body); if(!parsed.success)return fail(res,400,"INVALID_INPUT",parsed.error.issues.map(x=>x.message).join("; "));
 if(activeRun)return fail(res,409,"CONFLICT","Another benchmark run is already running.");
 const {label,model,topK,ks}=parsed.data; activeRun=true;
 try {const coverage=await repository.checkEmbeddingCoverage(model);if(coverage.embeddingCount!==coverage.documentCount){activeRun=false;return fail(res,409,"CONFLICT",`Missing embeddings for model ${model}: ${coverage.embeddingCount}/${coverage.documentCount}.`);}
   const inputs=await loadScifactInputs();
   let created!: (id:string)=>void; let failedBeforeCreate!: (error:unknown)=>void;
   const idReady=new Promise<string>((resolve,reject)=>{created=resolve;failedBeforeCreate=reject;});
   void runBenchmark({label,topK,ks},{repository,retriever:new DenseRetriever(new LocalEmbeddingProvider(model),pool),embeddingModel:model,datasetManifest:inputs.manifest,id:randomUUID,onCreated:experiment=>created(experiment.id)}).catch(error=>failedBeforeCreate(error)).finally(()=>{activeRun=false;});
   let id:string; try{id=await idReady;}catch{return internal(res);}
   return ok(res,{id},202);
 } catch {activeRun=false;return internal(res);}
});
app.get("/api/v1/experiments",async(_req,res)=>{try{const r=await pool.query(`SELECT id,label,embedding_model AS model,status,created_at,aggregate_metrics,latency FROM experiments ORDER BY created_at DESC`);return ok(res,r.rows);}catch{return internal(res);}});
app.get("/api/v1/experiments/:id",async(req,res)=>{try{const [e,c]=await Promise.all([pool.query(`SELECT id,label,embedding_model AS model,config,status,created_at,aggregate_metrics,latency,error_summary FROM experiments WHERE id=$1`,[req.params.id]),pool.query(`SELECT count(*) FILTER(WHERE status IN ('success','failed','skipped'))::int AS done,(SELECT count(*) FROM queries WHERE id IN (SELECT DISTINCT query_id FROM qrels))::int AS total FROM experiment_results WHERE experiment_id=$1`,[req.params.id])]);if(!e.rowCount)return fail(res,404,"NOT_FOUND","Experiment not found.");return ok(res,{...e.rows[0],progress:c.rows[0]});}catch{return internal(res);}});
app.get("/api/v1/experiments/:id/results",async(req,res)=>{const q=resultsQuerySchema.safeParse(req.query);if(!q.success)return fail(res,400,"INVALID_INPUT","Invalid pagination parameters.");try{const exists=await pool.query("SELECT 1 FROM experiments WHERE id=$1",[req.params.id]);if(!exists.rowCount)return fail(res,404,"NOT_FOUND","Experiment not found.");const values=[req.params.id,...(q.data.weak==="true"?[1]:[]),q.data.pageSize,(q.data.page-1)*q.data.pageSize];const where=q.data.weak==="true"?"AND (r.metrics->>'rr')::float < $2":"";const limitIndex=q.data.weak==="true"?3:2,offsetIndex=limitIndex+1;const rows=await pool.query(`SELECT q.id AS "queryId",q.text AS "queryText",r.status,r.metrics AS scores,r.error_category AS "errorCategory",(SELECT min((x->>'rank')::int) FROM jsonb_array_elements(COALESCE(r.retrieved,'[]'::jsonb)) x JOIN qrels qr ON qr.query_id=q.id AND qr.doc_id=x->>'documentId' AND qr.grade>0) AS "firstCorrectRank" FROM queries q JOIN experiment_results r ON r.query_id=q.id WHERE r.experiment_id=$1 ${where} ORDER BY q.id LIMIT $${limitIndex} OFFSET $${offsetIndex}`,values);return ok(res,{rows:rows.rows,page:q.data.page,pageSize:q.data.pageSize});}catch{return internal(res);}});
app.get("/api/v1/experiments/:id/results/:queryId",async(req,res)=>{try{const r=await pool.query(`SELECT q.text AS "queryText",x.status,x.retrieved FROM experiment_results x JOIN queries q ON q.id=x.query_id WHERE x.experiment_id=$1 AND x.query_id=$2`,[req.params.id,req.params.queryId]);if(!r.rowCount)return fail(res,404,"NOT_FOUND","Experiment result not found.");const docs=await pool.query(`SELECT d.id,d.title FROM documents d WHERE d.id IN (SELECT doc_id FROM qrels WHERE query_id=$1 AND grade>0) OR d.id IN (SELECT value->>'documentId' FROM experiment_results e CROSS JOIN LATERAL jsonb_array_elements(COALESCE(e.retrieved,'[]'::jsonb)) value WHERE e.experiment_id=$2 AND e.query_id=$1)`,[req.params.queryId,req.params.id]);const byId=new Map(docs.rows.map(x=>[x.id,x]));const relevant=await pool.query("SELECT doc_id FROM qrels WHERE query_id=$1 AND grade>0",[req.params.queryId]);const answer=new Set(relevant.rows.map(x=>x.doc_id));const retrieved=(r.rows[0].retrieved??[]).map((x:{documentId:string;rank:number;score?:number})=>({...x,title:byId.get(x.documentId)?.title??x.documentId,correct:answer.has(x.documentId)}));const seen=new Set(retrieved.map((x:{documentId:string})=>x.documentId));return ok(res,{queryText:r.rows[0].queryText,status:r.rows[0].status,answerKeyDocuments:relevant.rows.map(x=>({documentId:x.doc_id,title:byId.get(x.doc_id)?.title??x.doc_id})),retrieved,missedRelevantDocuments:relevant.rows.filter(x=>!seen.has(x.doc_id)).map(x=>({documentId:x.doc_id,title:byId.get(x.doc_id)?.title??x.doc_id}))});}catch{return internal(res);}});
async function comparable(id:string):Promise<ComparableExperiment|null>{const e=await pool.query<any>("SELECT id,dataset_manifest,aggregate_metrics,latency FROM experiments WHERE id=$1",[id]);if(!e.rowCount)return null;const rows=await pool.query<any>("SELECT query_id,status,metrics FROM experiment_results WHERE experiment_id=$1 ORDER BY query_id",[id]);return{id:e.rows[0].id,datasetManifest:e.rows[0].dataset_manifest,aggregateMetrics:e.rows[0].aggregate_metrics,latency:e.rows[0].latency,results:rows.rows.map(x=>({queryId:x.query_id,status:x.status,metrics:x.metrics}))};}
app.get("/api/v1/compare",async(req,res)=>{const p=z.object({baseline:z.string().uuid(),candidate:z.string().uuid()}).safeParse(req.query);if(!p.success)return fail(res,400,"INVALID_INPUT","baseline and candidate must be UUIDs.");try{const [a,b]=await Promise.all([comparable(p.data.baseline),comparable(p.data.candidate)]);if(!a||!b)return fail(res,404,"NOT_FOUND","Experiment not found.");try{return ok(res,compare(a,b));}catch(e){return fail(res,409,"CONFLICT",e instanceof Error?e.message:"Runs are incompatible.");}}catch{return internal(res);}});
app.use((_req,res)=>fail(res,404,"NOT_FOUND","Route not found."));
app.use((error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
 if(error instanceof SyntaxError && "status" in error && error.status===400)return fail(res,400,"INVALID_INPUT","Malformed JSON request body.");
 return internal(res);
});
const port=Number.parseInt(process.env.PORT ?? "3001",10);
app.listen(port,"0.0.0.0",()=>console.log(`RAGRE API listening on 0.0.0.0:${port}`));
