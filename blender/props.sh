#!/bin/bash
B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"; cd "$(dirname "$0")/.."
for n in "tree_leaf" "tree_twig" "tree_bark" "boulder rock" "lounge arm_legs arm_seat side" "stool vase_a vase_b vase_c" "twigs pachira_bark pachira_leaf"; do "$B" -b --factory-startup -P blender/props.py -- $n 2>&1 | grep -E "PROP|Error|line|twigs|leaves " & done; wait
