#!/bin/bash
set -e
# Refà public/sfx a partir dels packs CC0 descomprimits a $S (vegeu public/sfx/LLICENCIES.md).
S=${SFX_SRC:-/tmp/dl}; O=$(cd "$(dirname "$0")/../.." && pwd)/public/sfx; mkdir -p $O; rm -f $O/*.mp3
R="$S/rpg/RPG Sound Pack"; A=$S/80-CC0-RPG-SFX_0; B=$S/100-CC0-SFX_0; V=$S/sfx_100_v2; C=$S/80-CC0-creature-SFX_0; K=$S/casino/Audio
FX="silenceremove=start_periods=1:start_threshold=-50dB,loudnorm=I=-17:TP=-1.5:LRA=11,aresample=44100,alimiter=limit=0.89:level=false"
enc() { ffmpeg -v error -y -i "$1" -af "$FX${3:+,$3}" -ac 1 -c:a libmp3lame -b:a 96k "$O/$2.mp3"; }
mix() { out=$1; shift; ffmpeg -v error -y "$@" -ac 1 -c:a libmp3lame -b:a 96k "$O/$out.mp3"; }
i=1; for f in $K/dice-throw-{1,2,3}.ogg; do enc $f daus-$i; i=$((i+1)); done
enc $B/hit_03.ogg cop-1; enc $B/hit_04.ogg cop-2; enc $A/blade_02.ogg cop-3
i=1; for f in "$R/battle/swing.wav" "$R/battle/swing2.wav" "$R/battle/swing3.wav"; do enc "$f" fallada-$i; i=$((i+1)); done
enc "$R/battle/sword-unsheathe.wav" espasa-1; enc "$R/battle/sword-unsheathe3.wav" espasa-2
enc $A/creature_die_01.ogg derrotat-1; enc $C/hurt_02.ogg caure-1
enc $A/spell_fire_03.ogg foc-1; enc $A/spell_fire_05.ogg foc-2
mix explosio-1 -i $A/spell_fire_07.ogg -i $B/explosion.ogg -filter_complex "[0]volume=2.5[a];[1]adelay=350[b];[a][b]amix=inputs=2:normalize=0,$FX"
enc $V/sfx100v2_thunder_01.ogg tro-1 "atrim=0:3.5,afade=t=out:st=2.3:d=1.2"
enc "$R/battle/magic1.wav" magia-1; enc $A/spell_01.ogg magia-2; enc $A/spell_02.ogg magia-3
enc $A/item_gem_01.ogg cura-1; enc $A/item_gem_03.ogg cura-2
enc $B/door_open.ogg porta-obrir-1; enc $B/door_close_03.ogg porta-tancar-1; enc $B/door_close_01.ogg porta-tancar-2
enc $A/creature_roar_03.ogg rugit-1; enc $A/creature_roar_01.ogg rugit-2; enc $C/roar_02.ogg rugit-3
mix trampa-1 -i $B/slam_01.ogg -i $A/chain_01.ogg -filter_complex "[1]adelay=120[b];[0][b]amix=inputs=2:normalize=0,$FX"
i=1; for n in 01 02 03 04; do enc $A/item_coins_$n.ogg monedes-$i; i=$((i+1)); done
enc $B/bell_01.ogg campana-1; enc $B/gong_01.ogg gong-1
enc "$R/interface/interface1.wav" torn-1
mix passos-1 -i $V/sfx100v2_footstep_wood_01.ogg -i $V/sfx100v2_footstep_wood_03.ogg -i $V/sfx100v2_footstep_wood_01.ogg -i $V/sfx100v2_footstep_wood_04.ogg -filter_complex "[1]adelay=420[b];[2]adelay=840[c];[3]adelay=1260[d];[0][b][c][d]amix=inputs=4:normalize=0,$FX"
enc $B/glass_01.ogg taverna-1; enc $B/glass_03.ogg taverna-2
ls $O | wc -l; du -sh $O
