// Desktop-only Particle Morph pass benchmark. Run: node scripts/bench-particle-morph-web.mjs
// Builds a temporary browser harness from this checkout; does not edit application files.
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const source = new URL('../src/examples/particle-morph/', import.meta.url);
const dir = mkdtempSync(join(tmpdir(), 'particle-morph-web-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const put = (name, text) => writeFileSync(join(dir, name), text);
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: dir, stdio: 'inherit' });
  if (result.error || result.status !== 0) throw result.error ?? Error(command + ' exited with ' + result.status);
};

const edits = [
  [
    "step(n: number, p: SimIn) {",
    "step(n: number, p: SimIn, timestampWrites?: GPUComputePassTimestampWrites) {"
  ],
  [
    "enc.beginComputePass()",
    "enc.beginComputePass({ timestampWrites })"
  ],
  [
    "draw(to: GPUTexture, r: RenIn) {",
    "draw(to: GPUTexture, r: RenIn, timestampWrites?: GPURenderPassTimestampWrites) {"
  ],
  [
    "const pass = enc.beginRenderPass({",
    "const pass = enc.beginRenderPass({\n      timestampWrites,"
  ]
];
let engine = readFileSync(new URL('gpu.ts', source), 'utf8');
for (const [before, after] of edits) {
  if (engine.split(before).length !== 2) throw Error('Engine source differs; use the revision listed in the benchmark report');
  engine = engine.replace(before, after);
}
put('gpu.ts', engine);
copyFileSync(new URL('shapes.ts', source), join(dir, 'shapes.ts'));
copyFileSync(new URL('assets/pearl.bin', source), join(dir, 'pearl.bin'));
put('package.json', JSON.stringify({ private: true, type: 'module', dependencies: {
  'typegpu': '0.12.9', 'unplugin-typegpu': '0.12.7', 'esbuild': '0.25.12',
}}));

put("bench.ts", `import {d,tgpu} from 'typegpu';
import {COLS, ROWS, N, Engine} from './gpu';
import {landmark, matchByPlace} from './shapes';

const out=document.querySelector('pre')!;
const batches=15, perBatch=12, warmupFrames=60;
const full=[1206,2622], half=[603,1311];
const baseOrder=['A','B','B','A','B','A','A','B'];
const order=new URLSearchParams(location.search).has('reverse')?[...baseOrder].reverse():baseOrder;
async function run(){
  const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
  if(!adapter || adapter.info.isFallbackAdapter || !adapter.features.has('timestamp-query')) throw Error('Hardware timestamp query unavailable');
  const device=await adapter.requestDevice({requiredFeatures:['timestamp-query']});
  const errors:string[]=[];
  device.addEventListener('uncapturederror', e=>errors.push(e.error.message));
  const root=tgpu.initFromDevice({device});
  const format=navigator.gpu.getPreferredCanvasFormat();
  const picture=await fetch('./pearl.bin').then(async r=>{if(!r.ok)throw Error('picture HTTP '+r.status); return new Uint8Array(await r.arrayBuffer());});
  if(picture.length!==N*4) throw Error('Wrong picture size');
  const points=landmark('eiffel', N, 1.42, 0.12);
  let radius=0;
  for(let k=0;k<N;k++) radius=Math.max(radius,Math.hypot(points[k*3],points[k*3+2]));
  const goal=matchByPlace(points,COLS,ROWS);
  const aspect=full[0]/full[1], cell=2*aspect/COLS;
  const dt=1/60, step=1/120, n=2;
  const snapshots=[];
  for(const [block,cond] of order.entries()){
    const size=cond==='A'?full:half;
    const tex=device.createTexture({size,format,usage:GPUTextureUsage.RENDER_ATTACHMENT});
    const engine=new Engine(root,format);
    engine.setPicture(picture);
    engine.setGoal(goal);
    const qs=device.createQuerySet({type:'timestamp',count:4*perBatch});
    const bytes=qs.count*8;
    const gpu=device.createBuffer({size:bytes, usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
    const cpu=device.createBuffer({size:bytes, usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
    const sp={a:d.vec4f(step,0,0,100),b:d.vec4f(),c:d.vec4f(0.55,0.9,1.4,26),e:d.vec4f(cell,0.12,0,0)};
    const rp={cam:d.vec4f(aspect,0,cell*0.53,0),look:d.vec4f(radius,0.22,0,0)};
    let rate=0, spin=0;
    function frame(i:number, q=-1){
      const morph=i>=0;
      const since=(i+1)*dt+(morph?0:100);
      const turn=morph?Math.min(1,Math.max(0,since-2.2)):0;
      rate+=(turn-rate)*(1-Math.exp(-dt/0.4));
      spin+=0.32*dt*rate;
      sp.a.y=(i+warmupFrames+1)*dt; sp.a.z=morph?1:0; sp.a.w=since;
      sp.b.x=spin; sp.b.y=i===0?0.5/n:0; sp.b.z=0; sp.b.w=0.1;
      rp.cam.w+=((morph?1:0)-rp.cam.w)*(1-Math.exp(-dt/0.6));
      engine.step(n,sp,q<0?undefined:{querySet:qs,beginningOfPassWriteIndex:q,endOfPassWriteIndex:q+1});
      engine.draw(tex,rp,q<0?undefined:{querySet:qs,beginningOfPassWriteIndex:q+2,endOfPassWriteIndex:q+3});
    }
    for(let i=-warmupFrames;i<0;i++){frame(i); if((i+warmupFrames+1)%perBatch===0) await device.queue.onSubmittedWorkDone();}
    const samples=[];
    for(let j=0;j<batches;j++){
      for(let k=0;k<perBatch;k++) frame(j*perBatch+k,k*4);
      const enc=device.createCommandEncoder();
      enc.resolveQuerySet(qs,0,qs.count,gpu,0);
      enc.copyBufferToBuffer(gpu,0,cpu,0,bytes);
      device.queue.submit([enc.finish()]);
      await cpu.mapAsync(GPUMapMode.READ);
      const q=new BigUint64Array(cpu.getMappedRange());
      for(let k=0;k<q.length;k+=4){
        if(q[k]===0n || q[k+1]<q[k] || q[k+2]<q[k+1] || q[k+3]<q[k+2]) throw Error('Invalid timestamp sequence at '+[block,j,k]+': '+Array.from(q.slice(k,k+4)).join(','));
        samples.push([Number(q[k+1]-q[k]),Number(q[k+3]-q[k+2])]);
      }
      cpu.unmap();
      if(errors.length) throw Error(errors.join('\\n'));
    }
    engine.destroy(); tex.destroy(); qs.destroy(); gpu.destroy(); cpu.destroy();
    snapshots.push({condition:cond,size,samples});
    out.textContent=\`Completed \${block+1}/\${order.length} blocks\`;
  }
  device.destroy();
  return {adapter:{vendor:adapter.info.vendor,architecture:adapter.info.architecture},agent:navigator.userAgent,format,nParticles:N,stepsPerFrame:n,simulationStepSeconds:step,order,warmupFrames,unit:'ns',blocks:snapshots};
}
(globalThis as any).benchResult=run().then(result=>{out.textContent=JSON.stringify(result,null,2); return result;},error=>{out.textContent='ERROR: '+(error?.stack??error); return {error:String(error?.stack??error)};});
`);
put("index.html", "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>Particle Morph GPU benchmark</title><h1>Particle Morph GPU benchmark</h1><pre>Running...</pre><script type=\"module\" src=\"./bench.js\"></script></html>\n");
put("build.mjs", "import {build} from 'esbuild';\nimport typegpu from 'unplugin-typegpu/esbuild';\nawait build({entryPoints:['bench.ts'], outfile:'bench.js', bundle:true, format:'esm', target:'es2022', plugins:[typegpu()]});\n");
put("server.mjs", "import { createServer } from 'node:http';\nimport { createReadStream } from 'node:fs';\nconst files = {'/':['index.html','text/html'], '/bench.js':['bench.js','text/javascript'], '/pearl.bin':['pearl.bin','application/octet-stream']};\ncreateServer((req,res) => {\n  const entry = files[new URL(req.url,'http://localhost').pathname];\n  if (!entry) { res.writeHead(404).end(); return; }\n  res.setHeader('Content-Type',entry[1]);\n  res.setHeader('Cache-Control','no-store');\n  createReadStream(entry[0]).pipe(res);\n}).listen(Number(process.env.PORT ?? 0),'127.0.0.1',function(){ console.log(`http://127.0.0.1:${this.address().port}/`); });\n");

run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund']);
run(process.execPath, ['build.mjs']);
const server = spawn(process.execPath, ['server.mjs'], { cwd: dir, stdio: 'inherit' });
server.on('error', error => { console.error(error); process.exitCode = 1; });
server.on('exit', code => { process.exitCode = code ?? 0; });
process.on('SIGINT', () => server.kill());
process.on('SIGTERM', () => server.kill());
