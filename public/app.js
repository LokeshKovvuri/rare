const $ = id => document.getElementById(id);
const apiBase = document.querySelector('meta[name=rare-api-base]')?.content || '';
const storage = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }
};
const stored = storage.get('rare-chats-v1', []);
let chats = Array.isArray(stored) ? stored.filter(c => c && typeof c.id === 'string' && typeof c.title === 'string' && Array.isArray(c.messages) && c.messages.every(m => m && ['user','assistant'].includes(m.role) && typeof m.content === 'string')) : [];
let mode = 'server', localWorker = null, localReady = false, loadAbort = null, workerId = 0, verifying = false;
let activeId = null, accessCode = '', controller = null, provider = {configured: false}, providerChecked = false, providerUnavailable = false, checking = false;
// Only an unsent draft and its conversation identifier are kept in this tab.
const draftKey = 'rare-unsent-draft-v1';
let savedDraft = null;
try {
  const draft = JSON.parse(sessionStorage.getItem(draftKey));
  if (draft && typeof draft.prompt === 'string' && draft.prompt.length <= 8000) savedDraft = draft;
} catch {}
if (savedDraft && chats.some(c => c.id === savedDraft.chatId)) activeId = savedDraft.chatId;
function rememberDraft() {
  try {
    const prompt = $('prompt').value;
    if (prompt) sessionStorage.setItem(draftKey, JSON.stringify({chatId: activeId, prompt}));
    else sessionStorage.removeItem(draftKey);
  } catch {}
}
const active = () => chats.find(c => c.id === activeId);
const chatMode = chat => chat?.mode === 'local' ? 'local' : 'server';
const text = (tag, value, className) => { const el = document.createElement(tag); el.textContent = value; if (className) el.className = className; return el; };
const notify = message => { $('composer-alert').textContent = message || ''; $('composer-alert').hidden = !message; };
function save() { if(!storage.set('rare-chats-v1', chats)) notify('Unable to save history on this device.'); }
function showSidebar(open) {
  $('sidebar').classList.toggle('open', open);
  $('overlay').hidden = !open;
  $('open-nav').setAttribute('aria-expanded', String(open));
  if (open && matchMedia('(max-width:850px)').matches) $('close-nav').focus();
}
function setTitle() { $('title').textContent = active()?.title || 'New conversation'; }
function renderHistory() {
  const filter = $('history-search').value.trim().toLocaleLowerCase();
  const items = chats.filter(c => c.title.toLocaleLowerCase().includes(filter));
  $('chat-count').textContent = String(chats.length);
  $('history').replaceChildren();
  if (!items.length) $('history').append(text('p', filter ? 'No matching conversations.' : 'Your conversations will appear here when you send a message.', 'history-empty'));
  for (const chat of items) {
    const row = document.createElement('div'); row.className = 'history-row' + (chat.id === activeId ? ' active' : ''); row.dataset.mode=chatMode(chat);
    const link = text('button', chat.title, 'history-link'); link.type = 'button'; link.title = chat.title + ' (' + (chatMode(chat)==='local'?'Local AI':'Server AI') + ')';
    if (chat.id === activeId) link.setAttribute('aria-current', 'page');
    link.addEventListener('click', () => { if(controller) return; if(activeId !== chat.id){ activeId = chat.id; $('prompt').value=''; rememberDraft(); } notify(''); render(); adjustPrompt(); updateSend(); showSidebar(false); });
    const remove = text('button', '×', 'delete-chat'); remove.type = 'button'; remove.setAttribute('aria-label', 'Delete '+chat.title);
    remove.addEventListener('click', () => {
      if (controller) return;
      if (!window.confirm('Delete this conversation from this device?')) return;
      chats=chats.filter(c=>c.id!==chat.id); if(activeId===chat.id){ activeId=null; $('prompt').value=''; rememberDraft(); adjustPrompt(); updateSend(); } save(); render();
    });
    row.append(link, remove); $('history').append(row);
  }
}
function renderMessages() {
  const chat=active(); $('welcome').hidden=!!chat; $('messages').hidden=!chat;
  $('messages').replaceChildren();
  if (!chat) return;
  for(const message of chat.messages){
    const row=document.createElement('article'); row.className='message '+message.role;
    const avatar=text('span',message.role==='user'?'Y':'✳︎','avatar'); avatar.setAttribute('aria-hidden','true');
    const content=document.createElement('div'); content.className='message-content';
    content.append(text('p',message.role==='user'?'You':chatMode(chat)==='local'?'Rare · local AI':'Rare · server AI','message-label'),text('p',message.content,'message-text'));
    if(message.role==='assistant') {
      const copy=text('button','Copy response','message-copy'); copy.type='button';
      copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(message.content); copy.textContent='Copied'; setTimeout(()=>copy.textContent='Copy response',1400);}catch{notify('Clipboard access unavailable. Select and copy the response text.');}});
      content.append(copy);
    }
    row.append(avatar,content); $('messages').append(row);
  }
  if(controller) $('messages').append(text('p','Rare is thinking…','message-label'));
  $('conversation-area').scrollTop=$('conversation-area').scrollHeight;
}
function render() { setTitle(); renderHistory(); renderMessages(); }
function refreshStatus() {
  $('status').classList.toggle('connected',mode==='local'?localReady:provider.configured&&!!accessCode);
  $('status-label').textContent=mode==='local'?(localReady?'Local AI ready':'Local AI paused'):!providerChecked?'Checking connection…':providerUnavailable?'Backend unavailable':!provider.configured?'AI not configured':!accessCode?'Access code required':'Access verified';
  $('access-detail').textContent=!providerChecked?'Checking server status…':providerUnavailable?'The server may be starting or unreachable. Retry the status check.':!provider.configured?'The server administrator needs to configure the AI provider before server AI can answer messages.': 'This workspace uses '+provider.model+'. Verify the access code supplied by your administrator. Access verification does not test model availability.';
  $('access-code').disabled=!provider.configured || verifying;
  $('access-form').querySelector('.primary-button').disabled=!provider.configured || verifying;
  $('refresh-provider').disabled=checking || verifying;
  $('mode-toggle').textContent=mode==='local'?'Local AI · switch to server':'Server AI · switch to local';
  $('mode-disclaimer').textContent=mode==='local'?'Local model · prompts stay on this device. Short answers can be wrong.':'AI may make mistakes. Messages are sent to the configured server provider when you submit.';
  $('local-welcome').hidden=mode==='local';
}
async function checkProvider(){
  if(checking)return;
  checking=true; providerChecked=false; providerUnavailable=false; refreshStatus();
  try {
    for(let attempt=0;attempt<2;attempt++){
      try {
        const response=await fetch(apiBase+'/api/status',{cache:'no-store',signal:AbortSignal.timeout(45000)});
        if(response.ok){const data=await response.json(); if(typeof data.configured==='boolean'){provider=data; providerUnavailable=false; return;}}
      }catch{}
      providerUnavailable=true;
      if(attempt===0)await new Promise(resolve=>setTimeout(resolve,3000));
    }
    provider={configured:false};
  }finally{checking=false;providerChecked=true;refreshStatus();}
}
function settings(){ if(providerUnavailable || !provider.configured)checkProvider(); refreshStatus(); $('access-code').value=''; $('access-error').hidden=true; if(!$('access-dialog').open) $('access-dialog').showModal(); }
function changeMode(next) {
  if (mode===next) return;
  mode=next;
  if(active()&&chatMode(active())!==mode){activeId=null;rememberDraft();render();}
  refreshStatus();
}
function releaseLocalWorker(){
  if(localWorker)localWorker.terminate();
  localWorker=null;localReady=false;refreshStatus();
}
function localDialog(){
  if(controller||loadAbort)return;
  $('local-error').hidden=true;$('local-progress-text').hidden=true;$('local-progress').hidden=true;
  $('enable-local').disabled=false;
  $('enable-local').textContent='Download & enable local AI';
  if(!$('local-dialog').open)$('local-dialog').showModal();
}
function localProgress(data){
  if(!loadAbort)return;
  $('local-progress-text').hidden=false;
  if(data.type==='progress'){
    $('local-progress-text').textContent='Loading '+(data.file||'model')+' · '+data.percent+'%';
    $('local-progress').hidden=false;$('local-progress').value=data.percent;
  }else if(data.type==='stage'){
    $('local-progress-text').textContent=data.message;$('local-progress').hidden=true;
  }
}
function workerRequest(type,messages,signal,timeout){
  if(!localWorker)localWorker=new Worker('/local-worker.js',{type:'module'});
  const target=localWorker,id=++workerId;
  return new Promise((resolve,reject)=>{
    let timer;
    function cleanup(){clearTimeout(timer);target.removeEventListener('message',onMessage);target.removeEventListener('error',onError);signal?.removeEventListener('abort',onAbort);}
    function fail(error){cleanup();reject(error);}
    function onError(){fail(new Error('Local runtime could not start on this device.'));}
    function onAbort(){fail(new DOMException('Stopped','AbortError'));}
    function onMessage(event){
      const data=event.data||{};
      if(data.type==='progress'||data.type==='stage'){localProgress(data);return;}
      if(data.id!==id)return;
      if(data.type==='error')fail(new Error(data.message));
      if(data.type==='ready'||data.type==='reply'){cleanup();resolve(data);}
    }
    target.addEventListener('message',onMessage);target.addEventListener('error',onError);
    signal?.addEventListener('abort',onAbort,{once:true});
    timer=setTimeout(()=>fail(new Error('The local model timed out. Try again on a faster connection or device.')),timeout);
    if(signal?.aborted){onAbort();return;}
    target.postMessage({type,id,messages});
  });
}
async function enableLocal(){
  if(loadAbort)return;
  if(!('Worker' in window)||!('WebAssembly' in window)){ $('local-error').textContent='This browser does not support local AI.';$('local-error').hidden=false;return; }
  loadAbort=new AbortController();const signal=loadAbort.signal;
  $('enable-local').disabled=true;$('enable-local').textContent='Loading model…';
  $('local-error').hidden=true;$('local-progress-text').textContent='Starting on-device runtime…';$('local-progress-text').hidden=false;
  try {
    await workerRequest('load',null,signal,300000);
    localReady=true;changeMode('local');refreshStatus();$('local-dialog').close();
    notify('Local AI is ready. Your prompts stay on this device; answers are short.');
    $('prompt').focus();
  }catch(error){
    releaseLocalWorker();
    if(error.name!=='AbortError'){$('local-error').textContent=error.message;$('local-error').hidden=false;}
  }finally{loadAbort=null;$('enable-local').disabled=false;$('enable-local').textContent='Download & enable local AI';$('local-progress').hidden=true;}
}
function closeLocalDialog(){
  if(loadAbort)loadAbort.abort();
  if($('local-dialog').open)$('local-dialog').close();
}
function toggleMode(){
  if(controller||loadAbort)return;
  if(mode==='local'){releaseLocalWorker();changeMode('server');notify('Switched to server AI. Local conversation history is kept separate.');return;}
  localDialog();
}
function localContext(messages){
  const recent=[];
  let budget=4800;
  for(const m of messages.slice(-8).reverse()){
    const str=m.content.slice(0,Math.min(1800,budget));if(!str)break;
    recent.unshift({role:m.role,content:str});budget-=str.length;if(budget<=0)break;
  }
  if(recent[0]?.role==='assistant')recent.shift();
  return recent;
}
function contextMessages(messages) {
  const selected = [];
  for (const message of messages.slice(-30).reverse()) {
    const candidate = [{ role: message.role, content: message.content.slice(0, 8000) }, ...selected];
    if (new TextEncoder().encode(JSON.stringify({messages:candidate})).length > 95_000) break;
    selected.unshift(candidate[0]);
  }
  if (selected[0]?.role === 'assistant') selected.shift();
  return selected;
}
function updateSend() {
  $('send-label').textContent=controller?'Stop':'Send';
  $('send').disabled=!controller && !$('prompt').value.trim();
  $('prompt').disabled=!!controller;
  $('new-chat').disabled=!!controller;
  $('mode-toggle').disabled=!!controller;
}
function adjustPrompt(){
  $('prompt').style.height='auto';
  $('prompt').style.height=Math.min($('prompt').scrollHeight,180)+'px';
}
$('prompt').addEventListener('input',()=>{ adjustPrompt(); updateSend(); rememberDraft(); });
$('prompt').addEventListener('keydown',event=>{
  if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault(); if(!$('send').disabled) $('composer').requestSubmit();}
});
$('composer').addEventListener('submit',async event=>{
  event.preventDefault();
  if(controller){controller.abort(); return;}
  const prompt=$('prompt').value.trim();
  if(!prompt)return;
  let chat=active();
  if(chat&&chatMode(chat)!==mode){notify('This conversation belongs to '+(chatMode(chat)==='local'?'local AI':'server AI')+'. Switch modes or create a new conversation; history will not be sent across modes.');return;}
  if(mode==='local'){
    if(!localReady){notify('Enable the local model to continue.');localDialog();return;}
    if(prompt.length>1800){notify('Local AI accepts up to 1,800 characters per message. Shorten your draft or switch to server AI.');return;}
  }else{
    if(!providerChecked){notify('Checking the AI provider. Please try again shortly.'); return;}
    if(providerUnavailable){notify('The backend may be starting or unreachable. Your draft remains here; retry shortly.');checkProvider();return;}
    if(!provider.configured){notify('The AI provider is not configured. Your message has not been sent. Try local AI without a key.');return;}
    if(!accessCode){notify('Verify your workspace access code before sending.');settings();return;}
  }
  if(!chat){chat={id:crypto.randomUUID(),title:prompt.replace(/\s+/g,' ').slice(0,70),messages:[],mode};chats.unshift(chat);activeId=chat.id;}
  chat.messages.push({role:'user',content:prompt});
  const originalId=chat.id;
  $('prompt').value=''; adjustPrompt(); notify(''); controller=new AbortController(); updateSend(); render();
  try {
    let data;
    if(mode==='local'){
      data=await workerRequest('generate',localContext(chat.messages),controller.signal,120000);
    }else{
      const response=await fetch(apiBase+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json','X-Rare-Access-Code':accessCode},body:JSON.stringify({messages:contextMessages(chat.messages)}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(120000)])});
      data=await response.json().catch(()=>({error:'The backend is temporarily unavailable. Please retry.'}));
      if(!response.ok){if(response.status===401){accessCode='';refreshStatus();}throw new Error(data.error || 'Unable to send message.');}
    }
    if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('AI returned an empty reply. Please retry.');
    chat.messages.push({role:'assistant',content:data.reply});
    save();
    rememberDraft();
  }catch(error){
    if(mode==='local')releaseLocalWorker();
    chat.messages.pop();
    if(!chat.messages.length){chats=chats.filter(c=>c.id!==originalId);activeId=null;}
    $('prompt').value=prompt;
    rememberDraft();
    notify(error.name==='AbortError'?'Request stopped. Your draft was restored.':error.message+' Your draft was restored.');
  }finally{controller=null;adjustPrompt();updateSend();render();$('prompt').focus();}
});
$('new-chat').addEventListener('click',()=>{ if(controller)return; activeId=null;$('prompt').value='';rememberDraft();notify('');render();showSidebar(false);adjustPrompt();updateSend();$('prompt').focus();});
$('history-search').addEventListener('input',renderHistory);
for(const button of document.querySelectorAll('.starter')) button.addEventListener('click',()=>{$('prompt').value=button.dataset.prompt;adjustPrompt();updateSend();rememberDraft();$('prompt').focus();});
$('open-nav').addEventListener('click',()=>showSidebar(true));
$('close-nav').addEventListener('click',()=>{showSidebar(false);$('open-nav').focus();});
$('overlay').addEventListener('click',()=>showSidebar(false));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('sidebar').classList.contains('open')){showSidebar(false);$('open-nav').focus();}});
$('settings').addEventListener('click',settings);
$('status').addEventListener('click',()=>{if(mode==='local'){if(!localReady)localDialog();else notify('Local AI is ready. Use the mode button to switch to server AI.');}else settings();});
$('close-dialog').addEventListener('click',()=>$('access-dialog').close());
$('refresh-provider').addEventListener('click',checkProvider);
$('access-form').addEventListener('submit',async event=>{
 event.preventDefault();
 const candidate=$('access-code').value.trim();
 if(!candidate||verifying)return;
 verifying=true;accessCode='';refreshStatus();$('access-error').hidden=true;
 try{
   const response=await fetch(apiBase+'/api/access/verify',{method:'POST',headers:{'X-Rare-Access-Code':candidate},signal:AbortSignal.timeout(60000)});
   const data=await response.json().catch(()=>({error:'Server could not verify access. Try again.'}));
   if(!response.ok||data.verified!==true)throw new Error(data.error||'Access could not be verified.');
   accessCode=candidate;$('access-dialog').close();$('access-code').value='';notify('Workspace access verified. You can send a message.');
 }catch(error){$('access-error').textContent=error.message;$('access-error').hidden=false;}
 finally{verifying=false;refreshStatus();}
});
$('mode-toggle').addEventListener('click',toggleMode);
$('local-welcome').addEventListener('click',localDialog);
$('enable-local').addEventListener('click',enableLocal);
$('close-local').addEventListener('click',closeLocalDialog);
$('cancel-local').addEventListener('click',closeLocalDialog);
$('local-dialog').addEventListener('cancel',()=>{if(loadAbort)loadAbort.abort();});
function setTheme(theme){document.documentElement.dataset.theme=theme;$('theme-label').textContent=theme==='dark'?'Light appearance':'Dark appearance';storage.set('rare-theme',theme);}
setTheme(storage.get('rare-theme','dark')==='light'?'light':'dark');
$('theme-toggle').addEventListener('click',()=>setTheme(document.documentElement.dataset.theme==='dark'?'light':'dark'));
if (savedDraft) $('prompt').value = savedDraft.prompt;
render(); adjustPrompt(); updateSend(); checkProvider();
