const $ = id => document.getElementById(id);
const apiBase = document.querySelector('meta[name=rare-api-base]')?.content || '';
const storage = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }
};
const stored = storage.get('rare-chats-v1', []);
let chats = Array.isArray(stored) ? stored.filter(c => c && typeof c.id === 'string' && typeof c.title === 'string' && Array.isArray(c.messages) && c.messages.every(m => m && ['user','assistant'].includes(m.role) && typeof m.content === 'string')) : [];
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
    const row = document.createElement('div'); row.className = 'history-row' + (chat.id === activeId ? ' active' : '');
    const link = text('button', chat.title, 'history-link'); link.type = 'button'; link.title = chat.title;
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
    content.append(text('p',message.role==='user'?'You':'Rare','message-label'),text('p',message.content,'message-text'));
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
  $('status').classList.toggle('connected',provider.configured && !!accessCode);
  $('status-label').textContent=!providerChecked?'Checking connection…':providerUnavailable?'Backend waking up':!provider.configured?'AI not configured':!accessCode?'Access code required':'Provider available';
  $('access-detail').textContent=providerUnavailable?'The free backend is starting. Close and reopen this panel to retry.':!provider.configured?'The server administrator needs to configure the AI provider before Rare can answer messages.': 'This workspace uses '+provider.model+'. Enter the access code supplied by your workspace administrator.';
  $('access-code').disabled=!provider.configured;
  $('access-form').querySelector('.primary-button').disabled=!provider.configured;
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
function settings(){ if(providerUnavailable)checkProvider(); refreshStatus(); $('access-code').value=accessCode; if(!$('access-dialog').open) $('access-dialog').showModal(); }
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
  if(!providerChecked){notify('Checking the AI provider. Please try again shortly.'); return;}
  if(providerUnavailable){notify('The backend is waking up. Your draft remains here; retry shortly.');checkProvider();return;}
  if(!provider.configured){notify('The AI provider is not configured. Your message has not been sent.');return;}
  if(!accessCode){notify('Enter your workspace access code before sending.');settings();return;}
  let chat=active();
  if(!chat){chat={id:crypto.randomUUID(),title:prompt.replace(/\s+/g,' ').slice(0,70),messages:[]};chats.unshift(chat);activeId=chat.id;}
  chat.messages.push({role:'user',content:prompt});
  const originalId=chat.id;
  $('prompt').value=''; adjustPrompt(); notify(''); controller=new AbortController(); updateSend(); render();
  try {
    const response=await fetch(apiBase+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json','X-Rare-Access-Code':accessCode},body:JSON.stringify({messages:contextMessages(chat.messages)}),signal:controller.signal});
    const data=await response.json().catch(()=>({error:'The backend is temporarily unavailable. Please retry.'}));
    if(!response.ok){if(response.status===401){accessCode='';refreshStatus();}throw new Error(data.error || 'Unable to send message.');}
    if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('The backend returned an empty reply. Please retry.');
    chat.messages.push({role:'assistant',content:data.reply});
    save();
    rememberDraft();
  }catch(error){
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
$('status').addEventListener('click',settings);
$('close-dialog').addEventListener('click',()=>$('access-dialog').close());
$('access-form').addEventListener('submit',event=>{event.preventDefault();accessCode=$('access-code').value.trim();$('access-dialog').close();refreshStatus();notify('');});
function setTheme(theme){document.documentElement.dataset.theme=theme;$('theme-label').textContent=theme==='dark'?'Light appearance':'Dark appearance';storage.set('rare-theme',theme);}
setTheme(storage.get('rare-theme','dark')==='light'?'light':'dark');
$('theme-toggle').addEventListener('click',()=>setTheme(document.documentElement.dataset.theme==='dark'?'light':'dark'));
if (savedDraft) $('prompt').value = savedDraft.prompt;
render(); adjustPrompt(); updateSend(); checkProvider();
