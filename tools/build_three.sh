#!/bin/sh
# Run at the repo root. Only needed to update the vendored Three.js subset.
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
npm install --prefix "$tmp" --no-audit --no-fund three@0.180.0 esbuild@0.25.11
echo 'export {WebGLRenderer,Scene,PerspectiveCamera,BufferGeometry,BufferAttribute,Float32BufferAttribute,Mesh,ShaderMaterial,DoubleSide,Vector3,Raycaster,Color,WebGLRenderTarget,DepthTexture,Vector2,OrthographicCamera,PlaneGeometry,MeshDepthMaterial,Matrix4,Sphere,Texture,RepeatWrapping} from "three";' > "$tmp/index.js"
"$tmp/node_modules/.bin/esbuild" "$tmp/index.js" --bundle --minify --format=esm --outfile=web/src/three.js --banner:js="/*! Three.js r180
$(cat "$tmp/node_modules/three/LICENSE")
*/"
# Three embeds GLSL as multiline strings. Remove only trailing whitespace.
sed 's/[[:blank:]]*$//' web/src/three.js > "$tmp/three.js"
mv "$tmp/three.js" web/src/three.js
