#!/bin/bash
# Cuts, sews and drapes garments at full detail, a few at a time: all.sh [name ...]
BL="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"; cd "$(dirname "$0")/.."; names=${@:-coat hoodie shirt puffer knit wide straight tee dress}
export BL; printf '%s\n' $names | xargs -P 5 -I{} bash -c 'L=0.012; case {} in coat|puffer) L=0.014;; hoodie) L=0.009;; esac; "$BL" -b --factory-startup -P blender/make.py -- {} L=$L > "$TEMP/dr_{}.log" 2>&1; grep -E "SAVED|Error" "$TEMP/dr_{}.log" || echo "FAILED {}"'
