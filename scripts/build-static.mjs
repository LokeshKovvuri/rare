import { cp, readFile, writeFile, rm } from 'node:fs/promises';
await rm('dist', {recursive:true,force:true});
await cp('public','dist',{recursive:true});
const index=await readFile('dist/index.html','utf8');
const meta = `<meta name="rare-api-base" content="https://rare-ai.onrender.com">\n<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://rare-ai.onrender.com; object-src 'none'; base-uri 'none'">`;
// Use double-quoted JavaScript strings so CSP source expressions are preserved.
await writeFile('dist/index.html',index.replace('</head>',meta+'\n</head>'));
