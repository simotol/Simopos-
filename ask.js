// "Ask anything": general questions to the person's own Gemini key, with live web search when that key allows it.
const SEARCHERS = ['gemini-2.5-flash-lite', 'gemini-2.5-flash']; // the models with a free web search allowance
const SYSTEM = `You are the assistant inside SimoPos, on a phone. Answer any question clearly and briefly in the person's language.
Say when you are unsure. For health questions give general information only, never a diagnosis or a personal dose, name the warning signs that need urgent care, and advise seeing a health worker. Do not help anyone cause harm.`;
const safeUrl = u => { try { return new URL(u).protocol === 'https:' ? u : null; } catch { return null; } };

/** call(path, body) talks to Google; model() names the usual model; returns { text, sources, widget, searched }. */
export async function askAnything({ call, models, model }, history) {
  const body = { systemInstruction: { parts: [{ text: SYSTEM }] }, contents: history.slice(-10) };
  const read = (j, searched) => {
    const c = j.candidates?.[0], g = c?.groundingMetadata;
    const text = c?.content?.parts?.filter(p => !p.thought).map(p => p.text ?? '').join('') ?? '';
    if (!text) throw new Error('No answer came back. Try asking another way.');
    const sources = (g?.groundingChunks ?? []).map(x => x.web).filter(w => w && safeUrl(w.uri)).slice(0, 6).map(w => ({ title: String(w.title || w.uri), url: w.uri }));
    return { text, sources, widget: g?.searchEntryPoint?.renderedContent ?? '', searched: searched && !!g?.groundingChunks?.length };
  };
  const names = await models();
  for (const name of SEARCHERS.filter(n => names.includes(n))) {
    try { return read(await call(`models/${name}:generateContent`, { ...body, tools: [{ google_search: {} }] }), true); }
    catch (e) { if (/internet|refused the key/.test(e.message)) throw e; }
  }
  return read(await call(`models/${await model()}:generateContent`, body), false);
}
