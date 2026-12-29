#!/bin/bash
# Finishes garments in parallel: finish.sh [name...]
B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"; cd "$(dirname "$0")/.."
for n in ${@:-coat tee_in tee knit hoodie shirt puffer dress wide straight}; do "$B" -b --factory-startup -P blender/finish.py -- $n 2>&1 | grep -E "FINI|Error|line" & done; wait
