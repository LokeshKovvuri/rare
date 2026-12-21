// Dedicated worker: only public weights are fetched. Prompt strings stay within this worker.
import { env, pipeline } from './vendor/transformers.min.js';
const MODEL = 'HuggingFaceTB/SmolLM2-135M-Instruct';
const REVISION = '12fd25f77366fa6b3b4b768ec3050bf629380bac';
env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true;
env.backends.onnx.wasm.wasmPaths = new URL('./vendor/',import.meta.url).href;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;
let generator;
let loading;
async function initialize() {
  if(generator) return;
  if (!loading) loading = pipeline('text-generation', MODEL, {
    revision: REVISION, dtype: 'q8', device: 'wasm',
    progress_callback: p => {
      if (p.status === 'progress' && Number.isFinite(p.progress)) self.postMessage({type:'progress',file:p.file,percent:Math.round(p.progress)});
      else if (p.status==='initiate') self.postMessage({type:'stage',message:'Fetching model files…'});
      else if (p.status==='done') self.postMessage({type:'stage',message:'Preparing local model…'});
    }
  }).then(g=>generator=g).finally(()=>loading=null);
  await loading;
}
self.addEventListener('message',async e=>{
  const {type,id,messages}=e.data || {};
  try {
    await initialize();
    if(type==='load') { self.postMessage({type:'ready',id}); return; }
    if(type!=='generate'||!Array.isArray(messages))throw new Error('Invalid local model request');
    const output=await generator(messages,{max_new_tokens:96,do_sample:false,repetition_penalty:1.1,return_full_text:false});
    const result=output?.[0]?.generated_text;
    const lastText=typeof result==='string'?result:Array.isArray(result)?result.at(-1)?.content:null;
    if(typeof lastText!=='string'||!lastText.trim()) throw new Error('No text returned');
    self.postMessage({type:'reply',id,reply:lastText.trim()});
  }catch(error){
    // Raw stack/errors are not exposed to users or the server.
    console.warn('Rare local inference failed:',error?.message||'Unknown error');
    self.postMessage({type:'error',id,message:'The local model could not load or answer. Check your internet connection and device memory, or switch to server AI.'});
  }
});
