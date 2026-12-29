#!/bin/bash
# try.sh out.png tag:name:fabric:#colour[:key=val,..] ...   drapes variants at once, then photographs them
BL="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"; cd "$(dirname "$0")/.."; out=$1; shift; cy=${CY:-1.2}; hf=${HF:-0.45}; an=${AN:-0,-40}; j=(); sf=()
for v in "$@"; do IFS=: read -r tag n fab col o <<< "$v"; [ "$tag" = - ] && tag=; "$BL" -b --factory-startup -P blender/make.py -- $n tag=$tag ${o//,/ } > "$TEMP/dr_$n$tag.log" 2>&1 & done; wait
i=0; for v in "$@"; do IFS=: read -r tag n fab col o <<< "$v"; [ "$tag" = - ] && tag=; echo "== $n$tag"; grep -E "sewn|SAVED|Error|error|frame .*/|Trace|line" "$TEMP/dr_$n$tag.log" | tail -${LG:-4}; j+=(--next "$out.$i.png" "${WITH:+$WITH,}$n$tag:$fab:$col" $an $cy $hf ${FEM:-m} ${PX:-560}); sf+=("$out.$i.png"); i=$((i+1)); done
"$BL" -b --factory-startup -P blender/look.py -- "${j[@]}" 2>&1 | grep -E "^Error"; a=(); for f in "${sf[@]}"; do a+=(-i "$f"); done; if [ $i -gt 1 ]; then ffmpeg -y -loglevel error "${a[@]}" -filter_complex ${ST:-hstack}=inputs=$i "$out"; else cp "${sf[0]}" "$out"; fi; rm -f "${sf[@]}"
