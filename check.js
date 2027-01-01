// A first look at a downloaded or received file. This is not an anti-virus: it reads what the file
// really is and gives its fingerprint, which VirusTotal can look up across many scanners.
const ascii = (b, at, text) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
/** What the first bytes say, whatever the name says. */
export function kindOf(b) {
  if (ascii(b, 0, 'MZ')) return { what: 'Windows program', risk: true };
  if (ascii(b, 0, '\x7fELF') || ascii(b, 0, 'dex\n')) return { what: 'program', risk: true };
  if (ascii(b, 0, '#!')) return { what: 'script', risk: true };
  if (ascii(b, 0, 'PK\x03\x04')) return { what: 'zip package (apps and documents are also zips)', risk: 'maybe' };
  if (ascii(b, 0, '%PDF')) return { what: 'PDF document', risk: 'maybe' };
  if (/^\s*<(!doctype html|html|script|svg)/i.test(String.fromCharCode(...b.slice(0, 64)))) return { what: 'web page or drawing that can hold scripts', risk: 'maybe' };
  if (ascii(b, 0, '\xff\xd8\xff') || ascii(b, 0, '\x89PNG') || ascii(b, 0, 'GIF8') || ascii(b, 8, 'WEBP')) return { what: 'picture', risk: false };
  if (ascii(b, 4, 'ftyp') || ascii(b, 0, '\x1aE\xdf\xa3')) return { what: 'video or audio', risk: false };
  if (ascii(b, 0, 'ID3') || ascii(b, 0, 'OggS') || ascii(b, 8, 'WAVE') || ascii(b, 0, 'fLaC') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return { what: 'audio', risk: false };
  return { what: 'unknown kind', risk: 'maybe' };
}
export function verdict(name, kind) {
  if (/\.(apk|xapk|exe|msi|bat|cmd|scr|js|vbs|jar|sh|ps1)$/i.test(name) || kind.risk === true)
    return '⛔ This can run on a device. Do not open it unless you know exactly who made it.';
  if (/\.(mp4|mkv|webm|mov|mp3|wav|jpe?g|png|gif|webp)$/i.test(name) && kind.risk !== false)
    return '⚠️ The name says media but the inside does not match. Be careful.';
  return kind.risk ? '⚠️ Check it below before opening.' : 'It looks like what it says. That does not prove it is safe.';
}

export function checkUi({ say }) {
  const $ = id => document.getElementById(id);
  $('kfile').onchange = async () => {
    const file = $('kfile').files[0]; $('kfile').value = '';
    if (!file) return;
    if (file.size > 300e6) return say('Too big to check here (over 300 MB).');
    say('Checking…'); $('kresult').hidden = true;
    try {
      const data = await file.arrayBuffer(), kind = kindOf(new Uint8Array(data.slice(0, 64)));
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(x => x.toString(16).padStart(2, '0')).join('');
      $('kwhat').textContent = `${file.name}\nReally is: ${kind.what}\n${verdict(file.name, kind)}\nFingerprint: ${hash}`;
      $('kvt').href = `https://www.virustotal.com/gui/file/${hash}`; $('kresult').hidden = false; say('Done. Nothing was uploaded.');
    } catch { say('Could not read that file.'); }
  };
}
