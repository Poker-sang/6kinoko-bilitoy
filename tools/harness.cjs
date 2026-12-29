// Local-only Playwright harness. Bind to an ephemeral IPv4 loopback port.
const {chromium}=require('playwright-core');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../runtime-builds',process.env.K6_BUILD||'dev');
const out=path.resolve(__dirname,'../test-results',process.env.K6_TEST||'dev');
fs.mkdirSync(out,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.wasm':'application/wasm','.data':'application/octet-stream','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.txt':'text/plain; charset=utf-8'};
// Ordinary gameplay tests model the second visit. The first-visit suite
// explicitly opts out and drives the real acknowledgement controls.
run.returning=page=>page.addInitScript(()=>{
  try {sessionStorage.setItem('6kinoko.web.welcome.v1','1');}catch(_){}
});
async function run(test,doc) {
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost').pathname;
    if(url==='/toy/kinoko-play/probe.html' && doc) {res.writeHead(200,{'Content-Type':mime['.html']});return res.end(doc);}
    const name=url.slice('/toy/kinoko-play/'.length)||'index.html';
    const file=path.join(root,name);
    if(!url.startsWith('/toy/kinoko-play/') || name.includes('..') || name.includes('\\') || !fs.existsSync(file) || !fs.statSync(file).isFile()) {res.writeHead(404);return res.end();}
    res.writeHead(200,{'Content-Type':mime[path.extname(name)]||'application/octet-stream','Content-Length':fs.statSync(file).size});
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/toy/kinoko-play/';
  let browser;
  try {
    browser=await chromium.launch({headless:true,executablePath:process.env.K6_EDGE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      args:['--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
    const errors=[];
    const open=async(options={},firstVisit=false)=>{
      const page=await browser.newPage({viewport:{width:844,height:390},locale:'zh-CN',...options});
      page.on('console',m=>{
        const text=m.text().slice(0,750);
        if(m.type()==='error' || /AN ERROR HAS OCCUR+ED|^Error in script/i.test(text.trim()))errors.push(text.trim());
        if(text.trim() && errors.length<3)console.log(m.type(),text);
      });
      page.on('pageerror',e=>{console.error(String(e.stack||e).slice(0,1800));errors.push(String(e));});
      await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
      if(!firstVisit)await run.returning(page);
      await page.goto(url+(doc?'probe.html':''),{waitUntil:'load'});
      return page;
    };
    await test({browser,open,errors,url,out,path,fs});
    if(errors.length)throw new Error(errors[0]);
  } finally { if(browser) await browser.close();server.close(); }
}
module.exports=run;
