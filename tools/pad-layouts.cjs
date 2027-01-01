// Exercise the actual controller poller without a game, storage or network.
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../web/controls.js'),'utf8');
const device={connected:true,mapping:'',axes:[0,0],index:0};
const context={navigator:{getGamepads:()=>[device]},performance};
const pad=vm.runInNewContext(src.slice(src.indexOf('const LEFT='),src.indexOf('const pad=new Controller'))+
  'Object.assign(Object.create(Controller.prototype),{contacts:new Map(),gamepad:0,refresh(){}})',context);
function check(n,axes,keys,expected) {
  device.axes=axes;
  device.buttons=Array.from({length:n},(_,i)=>({pressed:keys.includes(i)}));
  pad.pollGamepad();
  assert.equal(pad.gamepad,expected);
}
check(17,[1,0],[0,1,3,9],242);
check(16,[0,0],[14,12],5);
check(8,[0,0],[7],128);
check(11,[0,0,0,0,0,0,-1,1],[7],137);
const hat=v=>[0,0,0,0,0,0,0,0,0,v];
[4,6,2,10,8,9,1,5].forEach((mask,i)=>check(12,hat(i/3.5-1),[],mask));
for(const x of [0,1.2857,3.28])check(12,hat(x),[],0);
device.id='Vendor: 054c';
check(14,hat(0),[1,13],16);
device.mapping='standard';
check(17,hat(-1),[0,5,15],50);
device.connected=false;
check(17,[1,1],[0],0);
device.connected=true;
device.mapping='xr-standard';
check(16,[1,1],[0],0);
console.log('PASS simulated raw, POV, split hat, Sony, standard, disconnect and XR exclusion');
