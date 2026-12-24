// Dev only: pictures taken out of the recorded clips, to check them. await sheet('check', ['wheels', 'front'])  ->  shots/check.png, one row a clip
export async function sheet(name, clips, times = [0.01, 0.33, 0.66, 0.99], W = 640) {
  const H = (W * 9) / 16, canvas = new OffscreenCanvas(W * times.length, H * clips.length), g = canvas.getContext('2d');
  for (const [j, clip] of clips.entries()) {
    const url = URL.createObjectURL(await (await fetch(`/shots/film-${clip}.mp4?${Date.now()}`)).blob());
    await Promise.all(times.map(async (t, i) => {
      const v = document.createElement('video');
      v.muted = true;
      v.src = url;
      await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error(clip)); });
      await new Promise((ok) => { v.onseeked = ok; v.currentTime = v.duration * t; });
      await new Promise((ok) => { setTimeout(ok, 1500); }); // the picture follows the seek a little later
      g.drawImage(v, i * W, j * H, W, H);
      v.src = '';
    }));
    URL.revokeObjectURL(url);
  }
  await fetch(`/__shot?name=${name}`, { method: 'POST', body: await canvas.convertToBlob({ type: 'image/png' }) });
}
