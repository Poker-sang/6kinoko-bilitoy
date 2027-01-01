// The packager appends this factory to the ZIP's Emscripten loader, with a
// checked list of byte spans. Loose builds and offline HTML bypass it.
function delivery(engine, plan) {
  'use strict';
  const checksum = Uint32Array.from({length:256}, (_,i) => {
    for (let bit=0; bit<8; ++bit) i = (i>>>1) ^ (i&1 ? 0xedb88320 : 0);
    return i;
  });
  // Check the decoded response body, independent of transfer encoding,
  // HTTP Content-Length and the availability of secure-context APIs.
  async function download(file, retry, active, progress) {
    const cancel = new AbortController();
    active.set(file,cancel);
    let timer;
    function arm() {
      clearTimeout(timer);
      timer = setTimeout(() => cancel.abort(), 15000);
    }
    try {
      arm();
      const response = await fetch('./'+file.url, {
        signal:cancel.signal, cache:retry?'reload':'default', credentials:'same-origin'
      });
      if (!response.ok) throw Error('HTTP '+response.status);
      let crc = -1, used = 0;
      const bytes = new Uint8Array(file.size);
      function append(chunk) {
        if (used+chunk.length > file.size) throw Error('Oversized download');
        bytes.set(chunk,used);
        for (let i=0; i<chunk.length; ++i) crc = (crc>>>8)^checksum[(crc^chunk[i])&255];
        used += chunk.length;
        progress?.(Math.min(used,file.size-1));
        if (chunk.length) arm();
      }
      if (response.body?.getReader) {
        const reader = response.body.getReader();
        for (;;) {
          const {value,done} = await reader.read();
          if (done) break;
          append(value);
        }
      } else append(new Uint8Array(await response.arrayBuffer()));
      if (used !== file.size || (~crc>>>0) !== file.crc) throw Error('Incomplete download');
      progress?.(used);
      return bytes;
    } catch (error) {
      cancel.abort();
      throw error;
    } finally {
      clearTimeout(timer);
      active.delete(file);
    }
  }

  function scatter(file, bytes, write) {
    let index = 0;
    for (const [offset,length] of file.spans) {
      write(offset,bytes.subarray(index,index+length));
      index += length;
    }
  }

  async function preload(options) {
    const files = [plan.wasm, ...plan.parts];
    const total = files.reduce((sum,file) => sum+file.size,0);
    const data = new Uint8Array(plan.size);
    const active = new Map(), retries = new Set(), high = new Map();
    const failed = [];
    let loaded = 0, stopped = false, wasm;
    const report = () => options.onTransfer?.(loaded,total,retries.size>0);
    async function worker() {
      while (!stopped && !failed.length && files.length) {
        const file = files.shift();
        let bytes;
        for (let attempt=0; !stopped; ++attempt) {
          try {
            bytes = await download(file,attempt || retries.has(file),active,count => {
              // A retry replaces bytes, it never advances the bar twice.
              const previous = high.get(file) || 0;
              if (count > previous) {
                high.set(file,count);
                loaded += count-previous;
                retries.delete(file);
                report();
              }
            });
            break;
          } catch (error) {
            if (stopped) return;
            retries.add(file);
            report();
            if (navigator.onLine===false || attempt===2 || failed.length) {
              failed.push(file);
              return;
            }
            await new Promise(resolve => setTimeout(resolve,attempt ? 1800 : 500));
          }
        }
        if (stopped) return;
        if (file===plan.wasm) wasm = await WebAssembly.compile(bytes);
        else scatter(file,bytes,(offset,view) => data.set(view,offset));
      }
    }
    try {
      while (files.length) {
        await Promise.all([worker(),worker(),worker()]);
        if (failed.length) {
          // Coalesce parallel errors into one dialog. Keep verified parts
          // and the compiled Wasm in place across a network outage.
          if (!options.waitForNetwork) throw Error('资源下载中断，请检查网络后重新载入。');
          const totalFiles = plan.parts.length+1;
          await options.waitForNetwork(totalFiles-files.length-failed.length,totalFiles);
          files.unshift(...failed.splice(0));
        }
      }
      return {wasm,data};
    } finally {
      stopped = true;
      for (const request of active.values()) request.abort();
    }
  }

  function streamMusic(mod) {
    const tracks = new Map(Object.entries(plan.tracks));
    const pending = new Map();
    // The installable version already fills its own offline cache. It needs
    // demand reads only, including when navigator.onLine reports offline.
    const pwa = 'serviceWorker' in navigator && document.querySelector('link[rel="manifest"]');
    let last = '', wanted, timer, started = false, backoff = false;
    let failures = 0;
    function install(file,bytes) {
      // MEMFS may or may not share the original preload array. Write to the
      // mounted file itself. One JS turn, no partially available song.
      const stream = mod.FS.open('/6kinoko.bin','r+');
      try {
        scatter(file,bytes,(offset,chunk) => {
          if (mod.FS.write(stream,chunk,0,chunk.length,offset)!==chunk.length)
            throw Error('Incomplete music write');
        });
      } finally { mod.FS.close(stream); }
    }
    function later(ms) {
      clearTimeout(timer);
      timer = setTimeout(pump,ms);
    }
    async function load(path,file) {
      try {
        const bytes = await download(file,backoff || failures,pending);
        install(file,bytes);
        tracks.delete(path);
        backoff = false;
        if (wanted===file) wanted = null;
      } catch (error) {
        if (error.name==='AbortError' && wanted && wanted!==file) return;
        // Do not fan out failed background requests over an offline network.
        backoff = true;
        if (wanted===file && ++failures===2) mod.onMusicWait?.();
      } finally {
        if (wanted===file) {
          if (failures<3) later(failures===1 ? 600 : 2200);
        } else if (wanted) pump();
        else if (tracks.size && !backoff) later(180);
      }
    }
    function pump() {
      if (document.hidden || !started || !tracks.size) return;
      if (wanted) {
        // Never make the current level wait for two obsolete downloads.
        // The abort handler frees its slot and pumps the newest request.
        if (!pending.has(wanted) && failures<3) {
          if (pending.size<2) load(last,wanted);
          else pending.values().next().value.abort();
        }
        return;
      }
      const connection = navigator.connection;
      if (pwa || pending.size || backoff || navigator.onLine===false ||
          connection?.saveData || /2g/.test(connection?.effectiveType)) return;
      const [path,file] = tracks.entries().next().value;
      load(path,file);
    }
    mod.musicReady = path => {
      const key = path.replace(/\\/g,'/').replace(/^(?:\.\/|\/)+/,'').toLowerCase();
      if (last!==key) {
        last = key;
        wanted = tracks.get(key);
        failures = 0;
        if (wanted) pump();
      }
      return !wanted;
    };
    mod.startMusicDownloads = () => {
      started = true;
      const wake = () => {
        if (document.hidden) return;
        backoff = false;
        failures = 0;
        pump();
      };
      addEventListener('online',wake);
      document.addEventListener('visibilitychange',wake);
      if (wanted) pump();
      else later(1500);
    };
  }

  return async function launch(options) {
    const prepared = await preload(options);
    // Some Android browsers forbid synchronous main-thread instantiation
    // even for an already compiled module. Emscripten waits for receive()
    // and ignores a returned promise, so forward rejections to boot too.
    const mod = await new Promise((resolve,reject) => {
      engine({...options,
        getPreloadedPackage:(_name,size) => {
          if (size!==plan.size) throw Error('资源版本不一致，请重新载入。');
          return prepared.data.buffer;
        },
        instantiateWasm(imports,receive) {
          WebAssembly.instantiate(prepared.wasm,imports)
            .then(instance => receive(instance,prepared.wasm))
            .catch(reject);
          return {};
        }
      }).then(resolve,reject);
    });
    // Drop the loader's references. The filesystem and Wasm now own them.
    delete mod.getPreloadedPackage;
    delete mod.instantiateWasm;
    streamMusic(mod);
    return mod;
  };
}
