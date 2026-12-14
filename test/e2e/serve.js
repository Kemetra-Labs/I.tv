const http=require('http'),fs=require('fs'),path=require('path');
const base=process.argv[2], fx=process.argv[3];
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.m3u':'audio/x-mpegurl','.xml':'application/xml','.png':'image/png','.json':'application/json','.webm':'video/webm'};
http.createServer((req,res)=>{let u=decodeURIComponent(req.url.split('?')[0]);
 let file=u.startsWith('/fx/')?path.join(fx,u.slice(4)):path.join(base,u==='/'?'index.html':u);
 fs.stat(file,(e,st)=>{ if(e||!st.isFile()){res.writeHead(404);return res.end();}
  const h={'Content-Type':types[path.extname(file)]||'application/octet-stream','Access-Control-Allow-Origin':'*','Accept-Ranges':'bytes'};
  const m=/bytes=(\d*)-(\d*)/.exec(req.headers.range||'');
  if(m){const s=m[1]?+m[1]:0,en=m[2]?+m[2]:st.size-1;h['Content-Range']=`bytes ${s}-${en}/${st.size}`;h['Content-Length']=en-s+1;res.writeHead(206,h);fs.createReadStream(file,{start:s,end:en}).pipe(res);}
  else{h['Content-Length']=st.size;res.writeHead(200,h);fs.createReadStream(file).pipe(res);} });
}).listen(8099,()=>console.log('listening'));
