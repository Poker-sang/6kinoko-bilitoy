// Rasterize the existing local favicon for launcher sizes without sourcing
// any new artwork. Reuse the same isolated Chromium setup as the web tests.
const {chromium}=require('playwright-core');
const fs=require('node:fs');
const path=require('node:path');
(async()=>{
  const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const executablePath=process.env.K6_EDGE||(fs.existsSync(edge)?edge:undefined);
  const browser=await chromium.launch({headless:true,executablePath});
  try{
    const page=await browser.newPage({offline:true});
    const source=fs.readFileSync(path.join(__dirname,'../../web/cap.svg'),'utf8');
    const image=source.match(/href="(data:image\/png;base64,[^"]+)"/)?.[1];
    if(!image)throw Error('Expected the bundled 32-pixel game icon');
    const images=await page.evaluate(async src=>{
      const img=new Image();
      img.src=src;
      await img.decode();
      const result={};
      for(const size of [180,192,512]){
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=size;
        const c=canvas.getContext('2d');
        c.fillStyle='#193932';
        c.fillRect(0,0,size,size);
        c.imageSmoothingEnabled=false;
        // A circular mask leaves the whole central 80% safe. The original
        // emblem is roughly circular, with transparent corners.
        const d=Math.round(size*.375)*2;
        c.drawImage(img,(size-d)/2,(size-d)/2,d,d);
        result['icon-'+size+'.png']=canvas.toDataURL('image/png').split(',')[1];
      }
      return result;
    },image);
    process.stdout.write(JSON.stringify(images));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
