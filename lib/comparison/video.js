const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const execFile = require('node:util').promisify(require('node:child_process').execFile);

// Retain the measured frame intervals, holding each final frame to a shared end time.
async function renderVideo(tracks) {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'pacevane-video-'));
  try {
    const end = Math.max(...tracks.map(frames => frames.at(-1).timing)) + 1000;
    const args = ['-v','error'];
    const filters = [];
    for (const [i, frames] of tracks.entries()) {
      const manifest = [];
      for (const [j, frame] of frames.entries()) {
        const name = i + '-' + j + '.jpg';
        await fs.writeFile(path.join(cwd, name), Buffer.from(frame.data.split(',').at(-1), 'base64'));
        const start = j === 0 ? 0 : frame.timing;
        const duration = ((frames[j+1]?.timing ?? end) - start) / 1000;
        manifest.push('file ' + name, 'duration ' + Math.max(0.04, duration));
        if (j === frames.length - 1) manifest.push('file ' + name);
      }
      await fs.writeFile(path.join(cwd, i + '.txt'), manifest.join('\n') + '\n');
      args.push('-f','concat','-i',i + '.txt');
      filters.push('[' + i + ':v]scale=-2:540,setsar=1,fps=25[v' + i + ']');
    }
    if (tracks.length === 2) filters.push('[v0][v1]hstack[out]');
    await execFile(process.env.FFMPEG_PATH || 'ffmpeg', [...args, '-filter_complex', filters.join(';'),
      '-map', tracks.length === 2 ? '[out]' : '[v0]', '-an', '-pix_fmt','yuv420p','-c:v','libx264',
      '-preset','veryfast','-movflags','+faststart','out.mp4'], { cwd, windowsHide: true, timeout: 60000 });
    return await fs.readFile(path.join(cwd, 'out.mp4'));
  } finally { await fs.rm(cwd, { recursive: true, force: true, maxRetries: 5 }); }
}
module.exports = { renderVideo };
