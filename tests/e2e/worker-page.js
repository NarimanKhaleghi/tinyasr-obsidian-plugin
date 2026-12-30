// The in-page part of tests/e2e/browser-worker-harness.mjs. Loads the real assets from the harness server, starts
// the engine Worker from a Blob URL exactly like the plugin (worker-client.ts), and runs the protocol by hand so
// the test does not depend on the Obsidian API.
async function runHarness(base) {
	const b64 = async path => {
		const buf = await (await fetch(base + path)).arrayBuffer();
		let s = "";
		const bytes = new Uint8Array(buf);
		for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
		return btoa(s);
	};
	const gunzip = async buf => new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();

	const t0 = performance.now();
	const workerSrc = await (await fetch(base + "/worker.js")).text();
	const url = URL.createObjectURL(new Blob([workerSrc], { type: "text/javascript" }));
	const worker = new Worker(url);
	let nextId = 1;
	const pending = new Map();
	worker.onmessage = ev => {
		const p = pending.get(ev.data.id);
		if (p) { pending.delete(ev.data.id); p(ev.data); }
	};
	const request = (msg, transfer = []) =>
		new Promise((resolve, reject) => {
			const id = nextId++;
			pending.set(id, res => (res.type === "ERROR" ? reject(new Error(`${res.code}: ${res.message}`)) : resolve(res)));
			worker.postMessage({ ...msg, id }, transfer);
		});

	const ready = await request({ type: "INIT", wasmRelaxedB64: await b64("/tinyasr-relaxed.wasm"), wasmPlainB64: await b64("/tinyasr.wasm"), mode: "worker" });
	const tInit = performance.now() - t0;

	const vad = await gunzip(await (await fetch(base + "/vad.onnx.gz")).arrayBuffer());
	await request({ type: "SET_VAD", vad }, [vad]);
	const asr = await gunzip(await (await fetch(base + "/model.tzf.gz")).arrayBuffer());
	const tLoad = performance.now();
	const loaded = await request({ type: "LOAD_MODEL", modelId: "en-ru-uk", asr }, [asr]);
	const loadMs = performance.now() - tLoad;

	// the fixture: 8 kHz 16-bit PCM → 16 kHz float32 (linear interpolation, as in the PoC)
	const wav = new DataView(await (await fetch(base + "/audio.wav")).arrayBuffer());
	const n = Math.floor((wav.byteLength - 44) / 2);
	const raw = new Float32Array(n);
	for (let i = 0; i < n; i++) raw[i] = wav.getInt16(44 + i * 2, true) / 32768;
	const pcm = new Float32Array(n * 2);
	for (let i = 0; i < pcm.length; i++) {
		const k = i >> 1, f = i & 1;
		pcm[i] = raw[Math.min(k, n - 1)] + (raw[Math.min(k + 1, n - 1)] - raw[Math.min(k, n - 1)]) * f;
	}

	await request({ type: "SESSION_START", modelId: "en-ru-uk", languageCode: "en", beam: 1 });
	const counts = {};
	let text = "";
	const CHUNK = 8000; // 0.5 s
	const tInf = performance.now();
	for (let off = 0; off < pcm.length; off += CHUNK) {
		const block = pcm.slice(off, Math.min(off + CHUNK, pcm.length));
		const res = await request({ type: "SESSION_PUSH", samples: block.buffer }, [block.buffer]);
		for (const e of res.events) {
			counts[e.type] = (counts[e.type] ?? 0) + 1;
			if (e.type === "commit") for (const w of e.words) text += (text ? " " : "") + w.text;
		}
	}
	for (const e of (await request({ type: "SESSION_FINISH" })).events) {
		counts[e.type] = (counts[e.type] ?? 0) + 1;
		if (e.type === "commit") for (const w of e.words) text += (text ? " " : "") + w.text;
		if (e.type === "replace") text = e.words.map(w => w.text).join(" ");
	}
	const infMs = performance.now() - tInf;
	const seconds = pcm.length / 16000;

	// language identification through the same worker
	const lid = await gunzip(await (await fetch(base + "/model.tzf.gz")).arrayBuffer());
	void lid;
	const detect = await request({ type: "SESSION_START", modelId: "en-ru-uk", languageCode: "fa", beam: 1 }).catch(e => ({ type: "ERROR", message: e.message }));
	await request({ type: "DISPOSE" });
	worker.terminate();
	URL.revokeObjectURL(url);

	return {
		userAgent: navigator.userAgent,
		crossOriginIsolated: self.crossOriginIsolated,
		handshake: ready.type,
		mode: ready.mode,
		simd: ready.simd,
		abi: ready.abiVersion,
		initMs: Math.round(tInit),
		loadMs: Math.round(loadMs),
		modelLanguages: loaded.languages,
		seconds: +seconds.toFixed(2),
		inferenceMs: Math.round(infMs),
		rtf: +(infMs / 1000 / seconds).toFixed(3),
		events: counts,
		negativeLanguageCheck: detect.type === "ERROR" ? detect.message : "UNEXPECTED SUCCESS",
		text,
	};
}

window.runHarness = runHarness;
