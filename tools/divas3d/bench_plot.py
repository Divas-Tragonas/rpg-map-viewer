"""Gràfica de fluïdesa d'una passada del banc (bench3d.mjs):
  python bench_plot.py <dir de la passada> [--from 2] [--to 12]
Dibuixa, per al llop seguit: velocitat real del model (m/s), la que «demana» l'animació
(timeScale × velocitat nativa), el clip actiu i l'interval entre fotogrames. Escriu motion.png."""
import json, os, sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

d = sys.argv[1]
a = sys.argv[2:]
t0 = float(a[a.index('--from') + 1]) if '--from' in a else 0
t1 = float(a[a.index('--to') + 1]) if '--to' in a else 1e9
which = a[a.index('--src') + 1] if '--src' in a else 'dm'
fr = json.load(open(os.path.join(d, f'{which}_frames.json')))
fr = [f for f in fr if f.get('tr')]
T0 = fr[0]['t']
ts, v, anim, iv, clips = [], [], [], [], []
for i in range(1, len(fr)):
    a_, b_ = fr[i - 1], fr[i]
    dt = (b_['t'] - a_['t']) / 1000
    t = (b_['t'] - T0) / 1000
    if t < t0 or t > t1 or dt <= 0:
        continue
    tr0, tr = a_['tr'], b_['tr']
    sp = ((tr['x'] - tr0['x']) ** 2 + (tr['z'] - tr0['z']) ** 2) ** 0.5 / dt
    ts.append(t); v.append(sp); iv.append(dt * 1000)
    anim.append(tr['ts'] * tr['native'] if tr['clip'] in ('walk', 'run', 'sprint') else 0)
    clips.append(tr['clip'])
fig, ax = plt.subplots(3, 1, figsize=(13, 7.5), sharex=True, gridspec_kw={'height_ratios': [3, 1, 1]})
ax[0].plot(ts, v, lw=1, label='velocitat real del model (m/s)')
ax[0].plot(ts, anim, lw=1, label='velocitat de l\'animació (timeScale × nativa)')
ax[0].set_ylabel('m/s'); ax[0].legend(loc='upper right'); ax[0].grid(alpha=.3)
names = sorted(set(clips)); idx = {c: i for i, c in enumerate(names)}
ax[1].scatter(ts, [idx[c] for c in clips], s=2)
ax[1].set_yticks(range(len(names))); ax[1].set_yticklabels(names); ax[1].grid(alpha=.3)
ax[2].plot(ts, iv, lw=.8); ax[2].set_ylabel('ms entre\nfotogrames'); ax[2].set_xlabel('s'); ax[2].grid(alpha=.3)
fig.suptitle(os.path.basename(os.path.normpath(d)) + f' ({which})')
fig.tight_layout()
out = os.path.join(d, f'motion_{which}.png')
fig.savefig(out, dpi=90)
print(out)
