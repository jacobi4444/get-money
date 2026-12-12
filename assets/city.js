(function () {
  var STEP = 18;
  var PEOPLE_SCALE = 0.42;
  // Cars were kit-meter span; nudge down so they read right vs people + door-scaled buildings.
  var VEHICLE_SPAN = 0.72;
  // Street bins / dumpsters were kit-meter tall and read huge next to scaled people + cars.
  var BIN_HEIGHT = 0.62;
  // Road deck top (mesh y=0.01, h=0.07) and sidewalk top (mesh y=0.06, h=0.1).
  var ROAD_TOP = 0.045;
  var WALK_TOP = 0.11;
  var PERSON_GROUND_Y = ROAD_TOP;
  var templates = {};
  var renderer = null;
  var scene = null;
  var camera = null;
  var actors = {};
  var marker = null;
  var canvas3d = null;
  var ready = false;
  var failed = false;
  var animating = [];
  var animClock = 0;
  var trashBins = [];
  var TRASH_BIN_IDS = {
    "street-litter-bin-005526": "bin",
    "recycling-and-refuse-bin-c39eae": "dumpster"
  };

  function personHeight(fullSize) {
    return fullSize * PEOPLE_SCALE;
  }
  function vehicleSize(spanMeters) {
    return spanMeters * VEHICLE_SPAN;
  }
  function binSize(heightMeters) {
    return heightMeters * BIN_HEIGHT;
  }

  function decode(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function readAccessor(json, buffer, binOffset, index) {
    var acc = json.accessors[index];
    var view = json.bufferViews[acc.bufferView];
    var comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[acc.type];
    var size = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[acc.componentType];
    var stride = view.byteStride || comps * size;
    var start = binOffset + (view.byteOffset || 0) + (acc.byteOffset || 0);
    var out = new Float32Array(acc.count * comps);
    var dv = new DataView(buffer);
    for (var i = 0; i < acc.count; i++) {
      for (var c = 0; c < comps; c++) {
        var o = start + i * stride + c * size;
        var v = 0;
        if (acc.componentType === 5126) v = dv.getFloat32(o, true);
        else if (acc.componentType === 5123) v = dv.getUint16(o, true);
        else if (acc.componentType === 5125) v = dv.getUint32(o, true);
        else if (acc.componentType === 5121) v = dv.getUint8(o);
        else if (acc.componentType === 5122) v = dv.getInt16(o, true);
        else if (acc.componentType === 5120) v = dv.getInt8(o);
        if (acc.normalized) {
          if (acc.componentType === 5121) v /= 255;
          else if (acc.componentType === 5123) v /= 65535;
          else if (acc.componentType === 5120) v = Math.max(v / 127, -1);
          else if (acc.componentType === 5122) v = Math.max(v / 32767, -1);
        }
        out[i * comps + c] = v;
      }
    }
    return { data: out, comps: comps, count: acc.count };
  }

  function makeGeometry(json, buffer, binOffset, prim) {
    var pos = readAccessor(json, buffer, binOffset, prim.attributes.POSITION);
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos.data, 3));
    if (prim.attributes.NORMAL !== undefined) {
      var nrm = readAccessor(json, buffer, binOffset, prim.attributes.NORMAL);
      geo.setAttribute("normal", new THREE.BufferAttribute(nrm.data, 3));
    }
    var colored = false;
    if (prim.attributes.COLOR_0 !== undefined) {
      var col = readAccessor(json, buffer, binOffset, prim.attributes.COLOR_0);
      geo.setAttribute("color", new THREE.BufferAttribute(col.data, col.comps));
      colored = true;
    }
    if (prim.attributes.JOINTS_0 !== undefined) {
      var joints = readAccessor(json, buffer, binOffset, prim.attributes.JOINTS_0);
      // Float32 like GLTFLoader — Uint16 skinIndex breaks skinning on some WebGL paths.
      geo.setAttribute("skinIndex", new THREE.BufferAttribute(joints.data, 4));
    }
    if (prim.attributes.WEIGHTS_0 !== undefined) {
      var weights = readAccessor(json, buffer, binOffset, prim.attributes.WEIGHTS_0);
      geo.setAttribute("skinWeight", new THREE.BufferAttribute(weights.data, 4));
    }
    if (prim.indices !== undefined) {
      var idx = readAccessor(json, buffer, binOffset, prim.indices);
      geo.setIndex(Array.prototype.slice.call(idx.data));
    }
    if (prim.attributes.NORMAL === undefined) geo.computeVertexNormals();
    return { geo: geo, colored: colored, materialIndex: prim.material };
  }

  function makeMaterial(json, materialIndex, colored, skinned) {
    var color = 0xffffff;
    var matInfo = materialIndex !== undefined && json.materials ? json.materials[materialIndex] : null;
    if (matInfo && matInfo.pbrMetallicRoughness && matInfo.pbrMetallicRoughness.baseColorFactor) {
      var f = matInfo.pbrMetallicRoughness.baseColorFactor;
      color = new THREE.Color(f[0], f[1], f[2]);
    }
    var MatType = skinned ? THREE.MeshPhongMaterial : THREE.MeshLambertMaterial;
    return new MatType({
      color: color,
      vertexColors: colored,
      side: THREE.DoubleSide,
      flatShading: true,
      skinning: !!skinned
    });
  }

  function parallelTraverse(a, b, cb) {
    cb(a, b);
    for (var i = 0; i < a.children.length; i++) parallelTraverse(a.children[i], b.children[i], cb);
  }

  function cloneSkinned(source) {
    var cloneLookup = new Map();
    var clone = source.clone(true);
    parallelTraverse(source, clone, function (srcNode, cloneNode) {
      cloneLookup.set(srcNode, cloneNode);
    });
    clone.traverse(function (node) {
      if (!node.isSkinnedMesh) return;
      var srcMesh = null;
      cloneLookup.forEach(function (cloned, src) {
        if (cloned === node) srcMesh = src;
      });
      if (!srcMesh || !srcMesh.skeleton) return;
      var bones = srcMesh.skeleton.bones.map(function (bone) { return cloneLookup.get(bone); });
      var skeleton = new THREE.Skeleton(bones, srcMesh.skeleton.boneInverses.map(function (m) { return m.clone(); }));
      node.bindMatrix.copy(srcMesh.bindMatrix);
      node.bind(skeleton, node.bindMatrix);
    });
    clone.userData.clips = source.userData.clips;
    clone.userData.animated = source.userData.animated;
    return clone;
  }

  function parseAnimations(json, buffer, binOffset, nodeObjs) {
    return (json.animations || []).map(function (anim) {
      var tracks = [];
      (anim.channels || []).forEach(function (channel) {
        var sampler = anim.samplers[channel.sampler];
        var target = nodeObjs[channel.target.node];
        if (!target || !target.name) return;
        var input = readAccessor(json, buffer, binOffset, sampler.input);
        var output = readAccessor(json, buffer, binOffset, sampler.output);
        var times = input.data;
        var values = output.data;
        var path = channel.target.path;
        if (path === "translation") tracks.push(new THREE.VectorKeyframeTrack(target.name + ".position", times, values));
        else if (path === "rotation") tracks.push(new THREE.QuaternionKeyframeTrack(target.name + ".quaternion", times, values));
        else if (path === "scale") tracks.push(new THREE.VectorKeyframeTrack(target.name + ".scale", times, values));
      });
      return new THREE.AnimationClip(anim.name || "clip", undefined, tracks);
    });
  }

  function parseModel(buffer) {
    var view = new DataView(buffer);
    var jsonLen = view.getUint32(12, true);
    var json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLen)));
    var binOffset = 20 + jsonLen + 8;
    var jointSet = {};
    (json.skins || []).forEach(function (skin) {
      (skin.joints || []).forEach(function (j) { jointSet[j] = true; });
    });
    var meshPrims = (json.meshes || []).map(function (mesh) {
      return mesh.primitives.map(function (prim) { return makeGeometry(json, buffer, binOffset, prim); });
    });
    var nodeObjs = new Array((json.nodes || []).length);
    var skinMeshes = [];

    function buildNode(index) {
      if (nodeObjs[index]) return nodeObjs[index];
      var node = json.nodes[index];
      var isJoint = !!jointSet[index];
      var obj;
      if (node.mesh !== undefined && node.skin !== undefined) {
        var parts = meshPrims[node.mesh];
        if (parts.length === 1) {
          obj = new THREE.SkinnedMesh(parts[0].geo, makeMaterial(json, parts[0].materialIndex, parts[0].colored, true));
          skinMeshes.push({ mesh: obj, skin: node.skin });
        } else {
          obj = new THREE.Group();
          parts.forEach(function (part) {
            var skinned = new THREE.SkinnedMesh(part.geo, makeMaterial(json, part.materialIndex, part.colored, true));
            obj.add(skinned);
            skinMeshes.push({ mesh: skinned, skin: node.skin });
          });
        }
      } else if (node.mesh !== undefined) {
        var plain = meshPrims[node.mesh];
        if (plain.length === 1) {
          obj = new THREE.Mesh(plain[0].geo, makeMaterial(json, plain[0].materialIndex, plain[0].colored, false));
        } else {
          obj = new THREE.Group();
          plain.forEach(function (part) {
            obj.add(new THREE.Mesh(part.geo, makeMaterial(json, part.materialIndex, part.colored, false)));
          });
        }
      } else if (isJoint) {
        obj = new THREE.Bone();
      } else {
        obj = new THREE.Object3D();
      }
      if (node.name) obj.name = node.name;
      if (node.matrix) {
        obj.applyMatrix4(new THREE.Matrix4().fromArray(node.matrix));
      } else {
        if (node.translation) obj.position.fromArray(node.translation);
        if (node.rotation) obj.quaternion.set(node.rotation[0], node.rotation[1], node.rotation[2], node.rotation[3]);
        if (node.scale) obj.scale.fromArray(node.scale);
      }
      nodeObjs[index] = obj;
      (node.children || []).forEach(function (child) {
        obj.add(buildNode(child));
      });
      return obj;
    }

    (json.nodes || []).forEach(function (_, index) { buildNode(index); });

    var root = new THREE.Group();
    var sceneIndex = json.scene || 0;
    (json.scenes[sceneIndex].nodes || []).forEach(function (nodeIndex) {
      root.add(nodeObjs[nodeIndex]);
    });
    root.updateMatrixWorld(true);

    (json.skins || []).forEach(function (skinDef, skinIndex) {
      var bones = (skinDef.joints || []).map(function (j) { return nodeObjs[j]; });
      var boneInverses = [];
      if (skinDef.inverseBindMatrices !== undefined) {
        var ibm = readAccessor(json, buffer, binOffset, skinDef.inverseBindMatrices);
        for (var i = 0; i < bones.length; i++) {
          boneInverses.push(new THREE.Matrix4().fromArray(ibm.data, i * 16));
        }
      }
      var skeleton = new THREE.Skeleton(bones, boneInverses);
      skinMeshes.forEach(function (entry) {
        if (entry.skin !== skinIndex) return;
        entry.mesh.normalizeSkinWeights();
        entry.mesh.updateMatrixWorld(true);
        entry.mesh.bind(skeleton, entry.mesh.matrixWorld);
      });
    });

    var clips = parseAnimations(json, buffer, binOffset, nodeObjs);
    root.userData.clips = clips;
    root.userData.animated = clips.length > 0;
    return root;
  }

  function findClip(clips, names, optional) {
    for (var i = 0; i < names.length; i++) {
      for (var j = 0; j < clips.length; j++) {
        if (clips[j].name === names[i]) return clips[j];
      }
    }
    return optional ? null : (clips[0] || null);
  }

  function setupLocomotion(wrap) {
    var clips = wrap.userData.clips;
    if (!clips || !clips.length) return;
    var mixer = new THREE.AnimationMixer(wrap);
    var idleClip = findClip(clips, ["Idle", "idle"]);
    var walkClip = findClip(clips, ["Walk", "Walking", "walk"]);
    var runClip = findClip(clips, ["Run", "Running", "run"], true);
    var idle = idleClip ? mixer.clipAction(idleClip) : null;
    var walk = walkClip ? mixer.clipAction(walkClip) : null;
    var run = runClip ? mixer.clipAction(runClip) : null;
    if (idle) idle.play();
    else if (walk) walk.play();
    wrap.userData.mixer = mixer;
    wrap.userData.idle = idle;
    wrap.userData.walk = walk;
    wrap.userData.run = run;
    wrap.userData.locomotion = idle ? "idle" : walk ? "walk" : "";
    animating.push(wrap);
  }

  // gait: "walk" (default) or "run" — run only when a Run clip exists.
  function setLocomotion(wrap, moving, gait) {
    if (!wrap || !wrap.userData || !wrap.userData.mixer) return;
    var idle = wrap.userData.idle;
    var walk = wrap.userData.walk;
    var run = wrap.userData.run;
    if (!idle || !walk) return;
    var next = "idle";
    if (moving) next = (gait === "run" && run) ? "run" : "walk";
    if (wrap.userData.locomotion === next) {
      // Keep run playback punched up even if already in that state.
      if (next === "run" && run) run.setEffectiveTimeScale(1.85);
      return;
    }
    var from = wrap.userData.locomotion === "run" ? run
      : wrap.userData.locomotion === "walk" ? walk
      : idle;
    var to = next === "run" ? run : next === "walk" ? walk : idle;
    if (!from || !to) return;
    if (from !== to) from.fadeOut(0.15);
    to.reset().setEffectiveWeight(1).setEffectiveTimeScale(next === "run" ? 1.85 : 1).fadeIn(0.15).play();
    wrap.userData.locomotion = next;
  }

  function findBreakBones(wrap) {
    if (wrap.userData.breakBones) return wrap.userData.breakBones;
    var bones = {};
    // Prefer the skinned skeleton bones so pose changes actually deform the mesh.
    wrap.traverse(function (node) {
      if (!node.isSkinnedMesh || !node.skeleton || !node.skeleton.bones) return;
      node.skeleton.bones.forEach(function (bone) {
        if (bone.name === "RightShoulder") bones.shoulder = bone;
        else if (bone.name === "RightArm") bones.arm = bone;
        else if (bone.name === "RightForeArm") bones.fore = bone;
        else if (bone.name === "RightHand") bones.hand = bone;
      });
    });
    if (!bones.arm) {
      wrap.traverse(function (node) {
        if (!node.isBone) return;
        if (node.name === "RightShoulder") bones.shoulder = node;
        else if (node.name === "RightArm") bones.arm = node;
        else if (node.name === "RightForeArm") bones.fore = node;
        else if (node.name === "RightHand") bones.hand = node;
      });
    }
    wrap.userData.breakBones = bones;
    return bones;
  }

  function characterForward(wrap) {
    var yaw = wrap.rotation.y || 0;
    return new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  }

  function characterRight(wrap) {
    var yaw = wrap.rotation.y || 0;
    return new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  }

  function handForwardScore(wrap, bones) {
    if (!bones.hand) return -1e9;
    wrap.updateMatrixWorld(true);
    var hand = new THREE.Vector3();
    bones.hand.getWorldPosition(hand);
    var chest = wrap.position.clone();
    chest.y += personHeight(1.1);
    return hand.sub(chest).dot(characterForward(wrap));
  }

  function lookArmAt(bone, worldTarget, axisFix) {
    if (!bone || !bone.parent) return;
    bone.parent.updateWorldMatrix(true, false);
    var dummy = wrapArmDummy(bone);
    // Keep dummy on the arm pivot in parent space, then lookAt in WORLD space.
    dummy.position.copy(bone.position);
    dummy.up.set(0, 1, 0);
    dummy.updateMatrixWorld(true);
    dummy.lookAt(worldTarget.x, worldTarget.y, worldTarget.z);
    bone.quaternion.copy(dummy.quaternion);
    if (axisFix === "x+") bone.rotateX(Math.PI / 2);
    else if (axisFix === "x-") bone.rotateX(-Math.PI / 2);
    else if (axisFix === "z+") bone.rotateZ(Math.PI / 2);
    else if (axisFix === "z-") bone.rotateZ(-Math.PI / 2);
    else if (axisFix === "y+") bone.rotateY(Math.PI / 2);
    else if (axisFix === "y-") bone.rotateY(-Math.PI / 2);
    else if (axisFix === "x+pi") bone.rotateX(Math.PI);
    bone.rotation.setFromQuaternion(bone.quaternion);
  }

  function wrapArmDummy(bone) {
    if (!bone.parent._breakDummy) {
      bone.parent._breakDummy = new THREE.Object3D();
      bone.parent.add(bone.parent._breakDummy);
    }
    return bone.parent._breakDummy;
  }

  function breakTargetWorld(wrap) {
    var jimmy = Math.sin((wrap.userData.breakInT || 0) * 18) * 0.03;
    // Prefer the real car door position when the game provides it.
    if (wrap.userData.breakTarget) {
      var t = wrap.userData.breakTarget;
      return new THREE.Vector3(t.x * STEP, personHeight(1.05) + jimmy, t.y * STEP);
    }
    var forward = characterForward(wrap);
    var right = characterRight(wrap);
    return wrap.position.clone()
      .add(new THREE.Vector3(0, personHeight(1.08) + jimmy, 0))
      .add(forward.multiplyScalar(personHeight(1.05)))
      .add(right.multiplyScalar(personHeight(0.14)));
  }

  function handTowardScore(wrap, bones, worldTarget) {
    if (!bones.hand) return -1e9;
    wrap.updateMatrixWorld(true);
    var hand = new THREE.Vector3();
    var origin = new THREE.Vector3();
    bones.hand.getWorldPosition(hand);
    (bones.shoulder || bones.arm).getWorldPosition(origin);
    var toHand = hand.clone().sub(origin);
    var toTarget = worldTarget.clone().sub(origin);
    if (toHand.lengthSq() < 1e-8 || toTarget.lengthSq() < 1e-8) return -1e9;
    return toHand.normalize().dot(toTarget.normalize());
  }

  function findDigBones(wrap) {
    if (wrap.userData.digBones) return wrap.userData.digBones;
    var right = findBreakBones(wrap);
    wrap.userData.digBones = {
      shoulder: right.shoulder || null,
      arm: right.arm || null,
      fore: right.fore || null,
      hand: right.hand || null
    };
    return wrap.userData.digBones;
  }

  function resetSpineBones(wrap) {
    if (!wrap) return;
    function resetBone(bone) {
      if (!bone || !bone.isBone) return;
      var n = (bone.name || "").toLowerCase();
      if (n.indexOf("spine") < 0 && n !== "hips" && n !== "pelvis") return;
      // Idle/walk often leave these unkeyed — snap upright after a dig lean.
      bone.rotation.set(0, 0, 0);
      if (bone.userData) bone.userData._digBase = null;
    }
    wrap.traverse(function (node) {
      if (node.isSkinnedMesh && node.skeleton && node.skeleton.bones) {
        node.skeleton.bones.forEach(resetBone);
      } else if (node.isBone) {
        resetBone(node);
      }
    });
  }

  // Procedural rummage: arms only (no spine writes — those stuck and stacked every dig).
  function applyDigPose(wrap, dt) {
    var bones = findDigBones(wrap);
    if (!bones.arm) return;
    wrap.userData.digT = (wrap.userData.digT || 0) + dt;
    var t = wrap.userData.digT;
    var rummage = Math.sin(t * 14);
    var rummage2 = Math.sin(t * 22 + 0.8);

    // Slight whole-body crouch on the root — fully restored in clearDigPose.
    if (wrap.userData._digRootBase === undefined) {
      wrap.userData._digRootBase = { x: wrap.rotation.x, z: wrap.rotation.z };
    }
    wrap.rotation.x = wrap.userData._digRootBase.x + 0.28 + rummage * 0.03;

    var target;
    if (wrap.userData.digTarget) {
      var d = wrap.userData.digTarget;
      target = new THREE.Vector3(d.x * STEP, personHeight(0.48) + rummage * 0.05, d.y * STEP);
    } else {
      var forward = characterForward(wrap);
      target = wrap.position.clone()
        .add(new THREE.Vector3(0, personHeight(0.5) + rummage * 0.04, 0))
        .add(forward.multiplyScalar(personHeight(0.75)));
    }

    wrap.updateMatrixWorld(true);
    var snapArm = bones.arm.quaternion.clone();
    var snapFore = bones.fore ? bones.fore.rotation.clone() : null;
    var axisFix = wrap.userData.digAxisFix;
    var bendSign = wrap.userData.digBendSign;
    if (axisFix === undefined || bendSign === undefined) {
      var fixes = ["x-", "x+", "z-", "z+", "y-", "y+", "x+pi", "none"];
      var bestFix = "x-";
      var bestSign = 1;
      var bestScore = -1e9;
      fixes.forEach(function (fix) {
        [1, -1].forEach(function (sign) {
          bones.arm.quaternion.copy(snapArm);
          if (bones.fore && snapFore) {
            bones.fore.rotation.copy(snapFore);
            bones.fore.rotation.x = snapFore.x + sign * 1.15;
          }
          lookArmAt(bones.arm, target, fix);
          wrap.updateMatrixWorld(true);
          var score = handTowardScore(wrap, bones, target);
          if (score > bestScore) {
            bestScore = score;
            bestFix = fix;
            bestSign = sign;
          }
        });
      });
      wrap.userData.digAxisFix = bestFix;
      wrap.userData.digBendSign = bestSign;
      axisFix = bestFix;
      bendSign = bestSign;
      bones.arm.quaternion.copy(snapArm);
      if (bones.fore && snapFore) bones.fore.rotation.copy(snapFore);
    }

    if (bones.fore && snapFore) {
      bones.fore.rotation.copy(snapFore);
      bones.fore.rotation.x += bendSign * (1.15 + rummage * 0.55);
      bones.fore.rotation.y += rummage2 * 0.18;
      bones.fore.rotation.z += rummage * 0.16;
    }
    lookArmAt(bones.arm, target, axisFix);
    if (bones.hand) {
      bones.hand.rotation.x += rummage * 0.45 * bendSign;
      bones.hand.rotation.z += rummage2 * 0.85;
    }
    wrap.updateMatrixWorld(true);
  }

  function clearDigPose(wrap) {
    if (!wrap || !wrap.userData) return;
    // Only snap spine when leaving a dig — not every idle frame (would fight the mixer).
    var hadDig = !!(wrap.userData.digT || wrap.userData._digRootBase !== undefined ||
      wrap.userData.digAxisFix !== undefined || wrap.userData.digTrash);
    wrap.userData.digT = 0;
    wrap.userData.digAxisFix = undefined;
    wrap.userData.digBendSign = undefined;
    wrap.userData.digTarget = null;
    wrap.userData.digTrash = false;
    if (wrap.userData._digRootBase) {
      wrap.rotation.x = wrap.userData._digRootBase.x;
      wrap.rotation.z = wrap.userData._digRootBase.z;
      wrap.userData._digRootBase = undefined;
    }
    if (hadDig) resetSpineBones(wrap);
  }

  // Procedural door-jimmy after mixer update (no Interact clip on tourist).
  function applyBreakInPose(wrap, dt) {
    var bones = findBreakBones(wrap);
    if (!bones.arm || !bones.hand) return;
    wrap.userData.breakInT = (wrap.userData.breakInT || 0) + dt;
    var t = wrap.userData.breakInT;
    var jimmy = Math.sin(t * 18);
    var jimmy2 = Math.sin(t * 26 + 0.8);

    wrap.updateMatrixWorld(true);
    var target = breakTargetWorld(wrap);

    var snapArm = bones.arm.quaternion.clone();
    var snapFore = bones.fore ? bones.fore.rotation.clone() : null;
    var axisFix = wrap.userData.breakAxisFix;
    var bendSign = wrap.userData.breakBendSign;

    if (axisFix === undefined || bendSign === undefined) {
      var fixes = ["x-", "x+", "z-", "z+", "y-", "y+", "x+pi", "none"];
      var bestFix = "x-";
      var bestSign = 1;
      var bestScore = -1e9;
      fixes.forEach(function (fix) {
        [1, -1].forEach(function (sign) {
          bones.arm.quaternion.copy(snapArm);
          if (bones.fore && snapFore) {
            bones.fore.rotation.copy(snapFore);
            bones.fore.rotation.x = snapFore.x + sign * 1.1;
          }
          lookArmAt(bones.arm, target, fix);
          wrap.updateMatrixWorld(true);
          var score = handTowardScore(wrap, bones, target);
          if (score > bestScore) {
            bestScore = score;
            bestFix = fix;
            bestSign = sign;
          }
        });
      });
      wrap.userData.breakAxisFix = bestFix;
      wrap.userData.breakBendSign = bestSign;
      axisFix = bestFix;
      bendSign = bestSign;
      bones.arm.quaternion.copy(snapArm);
      if (bones.fore && snapFore) bones.fore.rotation.copy(snapFore);
    }

    if (bones.fore && snapFore) {
      bones.fore.rotation.copy(snapFore);
      bones.fore.rotation.x += bendSign * (1.1 + jimmy * 0.45);
      bones.fore.rotation.y += jimmy2 * 0.14;
      bones.fore.rotation.z += jimmy * 0.12;
    }
    lookArmAt(bones.arm, target, axisFix);
    if (bones.hand) {
      bones.hand.rotation.x += jimmy * 0.4 * bendSign;
      bones.hand.rotation.z += jimmy2 * 0.75;
    }
    wrap.updateMatrixWorld(true);
  }

  function isMoving(entity) {
    if (!entity) return false;
    if (entity.slideT !== undefined && entity.slideT < 1) return true;
    if (entity.path && entity.path.length) return true;
    return false;
  }

  function doorName(node) {
    var name = (node.name || "").toLowerCase();
    if (name.indexOf("hatch") >= 0) return false;
    return name.indexOf("door") >= 0 || name.indexOf("entrance") >= 0 || name.indexOf("gate") >= 0 || name.indexOf("screen") >= 0 || name.indexOf("shutter") >= 0 || name.indexOf("entry") >= 0;
  }

  function groundOpenings(root) {
    root.updateMatrixWorld(true);
    var rootBox = new THREE.Box3().setFromObject(root);
    var base = rootBox.min.y;
    var buckets = {};
    var v = new THREE.Vector3();
    root.traverse(function (obj) {
      if (!obj.isMesh || !obj.geometry) return;
      var pos = obj.geometry.getAttribute("position");
      var col = obj.geometry.getAttribute("color");
      if (!pos || !col) return;
      for (var i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        obj.localToWorld(v);
        if (v.y > base + 4.2) continue;
        var ck = Math.round(col.getX(i) * 14) + "," + Math.round(col.getY(i) * 14) + "," + Math.round(col.getZ(i) * 14);
        var gx = Math.round(v.x * 1.6);
        var gz = Math.round(v.z * 1.6);
        var key = ck + ":" + gx + ":" + gz;
        var g = buckets[key];
        if (!g) {
          g = { ck: ck, gx: gx, gz: gz, minX: v.x, maxX: v.x, minY: v.y, maxY: v.y, minZ: v.z, maxZ: v.z, n: 0 };
          buckets[key] = g;
        }
        g.minX = Math.min(g.minX, v.x); g.maxX = Math.max(g.maxX, v.x);
        g.minY = Math.min(g.minY, v.y); g.maxY = Math.max(g.maxY, v.y);
        g.minZ = Math.min(g.minZ, v.z); g.maxZ = Math.max(g.maxZ, v.z);
        g.n++;
      }
    });
    var keys = Object.keys(buckets);
    var parent = {};
    keys.forEach(function (key) { parent[key] = key; });
    function find(key) {
      while (parent[key] !== key) {
        parent[key] = parent[parent[key]];
        key = parent[key];
      }
      return key;
    }
    function join(a, b) {
      var ra = find(a);
      var rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    }
    keys.forEach(function (key) {
      var g = buckets[key];
      for (var dx = -1; dx <= 1; dx++) {
        for (var dz = -1; dz <= 1; dz++) {
          if (!dx && !dz) continue;
          var other = g.ck + ":" + (g.gx + dx) + ":" + (g.gz + dz);
          if (buckets[other]) join(key, other);
        }
      }
    });
    var groups = {};
    keys.forEach(function (key) {
      var rootKey = find(key);
      var src = buckets[key];
      var g = groups[rootKey];
      if (!g) {
        groups[rootKey] = { minX: src.minX, maxX: src.maxX, minY: src.minY, maxY: src.maxY, minZ: src.minZ, maxZ: src.maxZ, n: src.n };
        return;
      }
      g.minX = Math.min(g.minX, src.minX); g.maxX = Math.max(g.maxX, src.maxX);
      g.minY = Math.min(g.minY, src.minY); g.maxY = Math.max(g.maxY, src.maxY);
      g.minZ = Math.min(g.minZ, src.minZ); g.maxZ = Math.max(g.maxZ, src.maxZ);
      g.n += src.n;
    });
    var heights = [];
    Object.keys(groups).forEach(function (key) {
      var g = groups[key];
      var h = g.maxY - g.minY;
      var wide = Math.max(g.maxX - g.minX, g.maxZ - g.minZ);
      var thin = Math.min(g.maxX - g.minX, g.maxZ - g.minZ);
      if (g.n < 8) return;
      if (h < 1.4 || h > 3.35) return;
      if (wide < 0.55 || wide > 3.8) return;
      if (thin > 0.95) return;
      if (g.minY > base + 0.72) return;
      heights.push(h);
    });
    return heights;
  }

  function doorHeight(root) {
    root.updateMatrixWorld(true);
    var heights = [];
    root.traverse(function (obj) {
      if (!obj.isMesh) return;
      var node = obj;
      var named = false;
      var hatch = false;
      while (node) {
        var name = (node.name || "").toLowerCase();
        if (name.indexOf("hatch") >= 0) hatch = true;
        if (doorName(node)) named = true;
        node = node.parent;
      }
      if (!named || hatch) return;
      var box = new THREE.Box3().setFromObject(obj);
      var size = box.getSize(new THREE.Vector3());
      if (size.y >= 1.35) heights.push(size.y);
    });
    var openings = groundOpenings(root);
    if (heights.length) {
      var namedMin = Math.min.apply(null, heights);
      if (openings.length) namedMin = Math.min(namedMin, Math.min.apply(null, openings));
      return namedMin;
    }
    if (openings.length) return Math.min.apply(null, openings);
    return 2.1;
  }

  function instance(id, target, mode) {
    var src = templates[id];
    if (!src) return new THREE.Group();
    var animated = !!src.userData.animated;
    var obj = animated ? cloneSkinned(src) : src.clone(true);
    obj.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(obj);
    var size = box.getSize(new THREE.Vector3());
    var scale = mode === "height"
      ? target / Math.max(size.y, 0.001)
      : target / Math.max(size.x, size.z, 0.001);
    if (mode === "building") {
      var door = doorHeight(obj);
      scale = 2.9 / Math.max(door, 0.2);
    }
    var center = box.getCenter(new THREE.Vector3());
    obj.position.x -= center.x;
    obj.position.z -= center.z;
    obj.position.y -= box.min.y;
    var wrap = new THREE.Group();
    wrap.add(obj);
    if (animated) wrap.scale.setScalar(scale);
    else obj.scale.multiplyScalar(scale);
    wrap.updateMatrixWorld(true);
    box.setFromObject(wrap);
    // Re-seat feet exactly on local y=0 after scale (no float, no bury).
    if (box.min.y !== 0) {
      if (animated) obj.position.y -= box.min.y / Math.max(scale, 0.0001);
      else obj.position.y -= box.min.y;
      wrap.updateMatrixWorld(true);
      box.setFromObject(wrap);
    }
    wrap.userData.height = box.max.y - box.min.y;
    wrap.userData.clips = obj.userData.clips;
    wrap.userData.animated = animated;
    wrap.userData.person = mode === "height";
    if (mode === "building") wrap.userData.door = 2.9;
    else if (animated) setupLocomotion(wrap);
    return wrap;
  }

  function buildingFootprint(item) {
    item.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(item);
    var size = box.getSize(new THREE.Vector3());
    var span = Math.max(size.x, size.z);
    return { w: span, d: span, h: size.y };
  }

  function shrinkBuilding(item, maxW, maxD) {
    var fp = buildingFootprint(item);
    if (fp.w <= maxW && fp.d <= maxD) return true;
    var factor = Math.min(maxW / Math.max(fp.w, 0.001), maxD / Math.max(fp.d, 0.001));
    var door = item.userData.door || 2.9;
    // Keep doors near human scale, but allow enough shrink that lots actually fill.
    var minFactor = Math.min(1, 1.35 / Math.max(door, 0.001));
    if (factor < minFactor) return false;
    item.scale.multiplyScalar(factor);
    item.userData.height *= factor;
    item.userData.door = door * factor;
    fp = buildingFootprint(item);
    return fp.w <= maxW + 0.08 && fp.d <= maxD + 0.08;
  }

  function isParkingGarage(id) {
    return id === "open-deck-car-park-7129fd"
      || id === "parking-garage-6e4f2c"
      || id === "multi-storey-car-park-021465";
  }

  // Span-fill only (no door shrink). Used for parking structures so decks stay car-scale.
  function fitBuildingSpan(id, maxW, maxD, fill) {
    if (!templates[id]) return null;
    fill = fill === undefined ? 0.98 : fill;
    var span = Math.min(maxW, maxD) * fill;
    var built = instance(id, span, "span");
    var fp = buildingFootprint(built);
    if (fp.w > maxW + 0.08 || fp.d > maxD + 0.08) {
      var factor = Math.min(maxW / Math.max(fp.w, 0.001), maxD / Math.max(fp.d, 0.001), 1);
      built.scale.multiplyScalar(factor);
      built.userData.height *= factor;
      built.updateMatrixWorld(true);
    }
    built.userData.door = Math.max(1.2, Math.min(2.9, built.userData.height * 0.32));
    return built;
  }

  // Always produce a building that fits the parcel. Prefer door scale; fall back to span fit.
  function fitBuildingToLot(id, maxW, maxD) {
    if (!templates[id]) return null;
    if (isParkingGarage(id)) return fitBuildingSpan(id, maxW, maxD, 0.98);
    var built = instance(id, 1, "building");
    var doorOk = shrinkBuilding(built, maxW, maxD);
    if (doorOk) {
      var doorFp = buildingFootprint(built);
      // Door-correct but needle-thin still looks like an empty pad — prefer span fill.
      if (Math.min(doorFp.w, doorFp.d) >= Math.min(maxW, maxD) * 0.62) return built;
    }
    return fitBuildingSpan(id, maxW, maxD, 0.92);
  }

  // City4CFD-style urban ratios (grid STEP ≈ block pitch; door height ~2.9 ≈ storey cue).
  // Carriageway + sidewalks = right-of-way; leftover is the parcel/lot depth.
  // Canyon target ~H/W 0.8–1.5 with door-scaled buildings (~4–9 tall).
  var ROAD_W = 5.0;
  var WALK_W = 1.55;
  var ROW_W = ROAD_W + WALK_W * 2;
  var ROAD_HALF_G = ROAD_W / (2 * STEP);
  var WALK_OUTER_G = (ROAD_W / 2 + WALK_W) / STEP;

  function onAsphalt(gx, gy) {
    var dx = Math.abs(gx - Math.round(gx));
    var dy = Math.abs(gy - Math.round(gy));
    var onEastWest = dy <= ROAD_HALF_G && gx >= -0.05 && gx <= 6.05;
    var onNorthSouth = dx <= ROAD_HALF_G && gy >= -0.05 && gy <= 6.05;
    return onEastWest || onNorthSouth;
  }

  function onSidewalk(gx, gy) {
    if (onAsphalt(gx, gy)) return false;
    var dx = Math.abs(gx - Math.round(gx));
    var dy = Math.abs(gy - Math.round(gy));
    // Corner pads + mid-block walk strips.
    if (dx <= WALK_OUTER_G && dy <= WALK_OUTER_G) return true;
    if (dy > ROAD_HALF_G && dy <= WALK_OUTER_G) return true;
    if (dx > ROAD_HALF_G && dx <= WALK_OUTER_G) return true;
    return false;
  }

  function groundHeightAt(gx, gy) {
    if (onSidewalk(gx, gy)) return WALK_TOP;
    if (onAsphalt(gx, gy)) return ROAD_TOP;
    // Lots / plaza — same deck as the walk so feet are not buried.
    return WALK_TOP;
  }
  var LOT_W = STEP - ROW_W;
  // Buildings may use nearly the full block face (old behavior). Visual ROW stays;
  // fitting against LOT_W alone was rejecting most door-scaled landmarks.
  var BUILD_INNER = STEP - 4.2;

  function cellLimit(count, inner, zone) {
    zone = zone || "commercial";
    // Fit to the visible lot pad (~LOT_W), not the oversized BUILD_INNER square.
    var pad = Math.min(inner, Math.max(LOT_W * 0.95, 8.5));
    if (zone === "commercial") {
      if (count <= 1) return { w: pad * 0.96, d: pad * 0.9 };
      if (count === 2) return { w: pad * 0.46, d: pad * 0.9 };
      return { w: pad * 0.46, d: pad * 0.46 };
    }
    if (zone === "industrial") {
      if (count <= 1) return { w: pad * 0.95, d: pad * 0.92 };
      return { w: pad * 0.46, d: pad * 0.75 };
    }
    if (count <= 1) return { w: pad * 0.9, d: pad * 0.9 };
    if (count === 2) return { w: pad * 0.46, d: pad * 0.85 };
    return { w: pad * 0.46, d: pad * 0.46 };
  }

  function addStatic(id, gx, gy, target, mode, rot, lift) {
    var item = instance(id, target, mode);
    var yLift = lift;
    if (yLift === undefined || yLift === null) {
      yLift = mode === "height" ? groundHeightAt(gx, gy) : 0;
    } else if (mode === "height") {
      yLift = groundHeightAt(gx, gy);
    }
    item.position.set(gx * STEP, yLift, gy * STEP);
    if (rot) item.rotation.y = rot;
    scene.add(item);
    if (TRASH_BIN_IDS[id]) {
      trashBins.push({ x: gx, y: gy, kind: TRASH_BIN_IDS[id] });
    }
    return item;
  }

  function faceStreet(slot) {
    if (slot[0] <= 0.38) return -Math.PI / 2;
    if (slot[0] >= 0.62) return Math.PI / 2;
    if (slot[1] >= 0.58) return 0;
    return Math.PI;
  }

  // Keep mid-lot slots centered; only edge slots pull toward the curb.
  function parcelAnchor(bx, by, slot, zone) {
    var setback = zone === "commercial" ? 0.22 : zone === "industrial" ? 0.26 : 0.28;
    var sx = slot[0];
    var sy = slot[1];
    if (sx <= 0.38) sx = setback;
    else if (sx >= 0.62) sx = 1 - setback;
    else sx = 0.5;
    if (sy <= 0.38) sy = setback;
    else if (sy >= 0.62) sy = 1 - setback;
    else sy = 0.5;
    return { x: bx + sx, y: by + sy, face: faceStreet(slot) };
  }

  function capBuildingHeight(item, maxH) {
    maxH = maxH || 14;
    if (!item.userData.height || item.userData.height <= maxH) return item;
    var factor = maxH / item.userData.height;
    // Squash height only — uniform scale was shrinking footprints back to empty pads.
    item.scale.y *= factor;
    item.userData.height *= factor;
    if (item.userData.door) item.userData.door *= factor;
    item.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(item);
    if (Math.abs(box.min.y) > 0.001) item.position.y -= box.min.y;
    return item;
  }

  function tintBuilding(item, seed) {
    var palette = [0xc4b6a2, 0xb7c0c7, 0xcfc6b8, 0xaeb6b0, 0xd2c2b0, 0xb9b3a8, 0xc8d0d4, 0xd7cbb8];
    var hex = palette[Math.abs(seed|0) % palette.length];
    item.traverse(function (node) {
      if (!node.isMesh || !node.material) return;
      var mats = Array.isArray(node.material) ? node.material : [node.material];
      mats.forEach(function (mat) {
        if (!mat || !mat.color) return;
        if (mat.vertexColors) return;
        var c = mat.color;
        // Recolor blank white OR near-black facades that vanish at night.
        if ((c.r > 0.92 && c.g > 0.92 && c.b > 0.92) || (c.r < 0.12 && c.g < 0.12 && c.b < 0.12)) {
          mat.color.setHex(hex);
        } else {
          // Lift dark midtones so buildings read against the night sky.
          c.r = Math.min(1, c.r * 1.25 + 0.08);
          c.g = Math.min(1, c.g * 1.25 + 0.08);
          c.b = Math.min(1, c.b * 1.25 + 0.08);
        }
      });
    });
    return item;
  }

  function buildCity() {
    trashBins = [];
    // Keep the base snug to the street grid so rim concrete doesn't read as empty lots.
    var span = STEP * 6 + ROAD_W + 1.2;
    var side = new THREE.MeshLambertMaterial({ color: 0x5c636c });
    var underside = new THREE.MeshLambertMaterial({ color: 0x454b52 });
    var top = new THREE.MeshLambertMaterial({ color: 0x6e757e });
    var ground = new THREE.Mesh(
      new THREE.BoxGeometry(span, 3.2, span),
      [side, side, top, underside, side, side]
    );
    ground.position.set(STEP * 3, -1.6, STEP * 3);
    scene.add(ground);

    var seamMat = new THREE.MeshLambertMaterial({ color: 0x9aa1a8 });
    for (var seamAt = 0; seamAt <= 6; seamAt++) {
      var seamX = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, STEP * 6 + 0.8), seamMat);
      seamX.position.set(seamAt * STEP, 0.012, STEP * 3);
      scene.add(seamX);
      var seamZ = new THREE.Mesh(new THREE.BoxGeometry(STEP * 6 + 0.8, 0.025, 0.16), seamMat);
      seamZ.position.set(STEP * 3, 0.012, seamAt * STEP);
      scene.add(seamZ);
    }
    var curbMat = new THREE.MeshLambertMaterial({ color: 0xc8ccd1 });
    var curbT = 0.85;
    var curbH = 0.28;
    var curbY = 0.12;
    var edge = span / 2 - curbT / 2;
    var curbN = new THREE.Mesh(new THREE.BoxGeometry(span, curbH, curbT), curbMat);
    curbN.position.set(STEP * 3, curbY, STEP * 3 - edge);
    scene.add(curbN);
    var curbS = new THREE.Mesh(new THREE.BoxGeometry(span, curbH, curbT), curbMat);
    curbS.position.set(STEP * 3, curbY, STEP * 3 + edge);
    scene.add(curbS);
    var curbW = new THREE.Mesh(new THREE.BoxGeometry(curbT, curbH, span - curbT * 2), curbMat);
    curbW.position.set(STEP * 3 - edge, curbY, STEP * 3);
    scene.add(curbW);
    var curbE = new THREE.Mesh(new THREE.BoxGeometry(curbT, curbH, span - curbT * 2), curbMat);
    curbE.position.set(STEP * 3 + edge, curbY, STEP * 3);
    scene.add(curbE);

    // Surface imprint order (City4CFD): lot → road → sidewalk → markings. Layers do not overlap.
    var roadMat = new THREE.MeshLambertMaterial({ color: 0x171b22 });
    var walkMat = new THREE.MeshLambertMaterial({ color: 0x9499a1 });
    var walkAlt = new THREE.MeshLambertMaterial({ color: 0x8a8f97 });
    var curbStrip = new THREE.MeshLambertMaterial({ color: 0xc9ced4 });
    var yellowMat = new THREE.MeshLambertMaterial({ color: 0xe8c94a });
    var whiteMat = new THREE.MeshLambertMaterial({ color: 0xeef1f5 });
    var lotPaved = [0x5e646c, 0x66625c, 0x5a6164, 0x68645e];
    var lotYard = [0x4a6b42, 0x45633e, 0x507248, 0x3f5e38];
    var lotIndustrial = [0x4a4e54, 0x52565c, 0x464a50];
    var roadReach = STEP * 6 + ROAD_W;
    var walkSeg = Math.max(2.4, STEP - ROAD_W - 0.35);

    for (var i = 0; i <= 6; i++) {
      var roadH = new THREE.Mesh(new THREE.BoxGeometry(roadReach, 0.07, ROAD_W), roadMat);
      roadH.position.set(STEP * 3, 0.01, i * STEP);
      scene.add(roadH);
      var roadV = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W, 0.07, roadReach), roadMat);
      roadV.position.set(i * STEP, 0.01, STEP * 3);
      scene.add(roadV);

      // Sidewalks only between intersections (not through the junction).
      for (var seg = 0; seg < 6; seg++) {
        var mid = (seg + 0.5) * STEP;
        var walkMatA = (i + seg) % 2 ? walkMat : walkAlt;
        var walkMatB = (i + seg) % 2 ? walkAlt : walkMat;
        if (i > 0) {
          var walkN = new THREE.Mesh(new THREE.BoxGeometry(walkSeg, 0.1, WALK_W), walkMatA);
          walkN.position.set(mid, 0.06, i * STEP - ROAD_W / 2 - WALK_W / 2);
          scene.add(walkN);
        }
        if (i < 6) {
          var walkS = new THREE.Mesh(new THREE.BoxGeometry(walkSeg, 0.1, WALK_W), walkMatB);
          walkS.position.set(mid, 0.06, i * STEP + ROAD_W / 2 + WALK_W / 2);
          scene.add(walkS);
        }
        if (i > 0) {
          var walkW = new THREE.Mesh(new THREE.BoxGeometry(WALK_W, 0.1, walkSeg), walkMatB);
          walkW.position.set(i * STEP - ROAD_W / 2 - WALK_W / 2, 0.06, mid);
          scene.add(walkW);
        }
        if (i < 6) {
          var walkE = new THREE.Mesh(new THREE.BoxGeometry(WALK_W, 0.1, walkSeg), walkMatA);
          walkE.position.set(i * STEP + ROAD_W / 2 + WALK_W / 2, 0.06, mid);
          scene.add(walkE);
        }

        var curbLen = walkSeg;
        var cN = new THREE.Mesh(new THREE.BoxGeometry(curbLen, 0.14, 0.16), curbStrip);
        cN.position.set(mid, 0.08, i * STEP - ROAD_W / 2);
        scene.add(cN);
        var cS = new THREE.Mesh(new THREE.BoxGeometry(curbLen, 0.14, 0.16), curbStrip);
        cS.position.set(mid, 0.08, i * STEP + ROAD_W / 2);
        scene.add(cS);
        var cW = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, curbLen), curbStrip);
        cW.position.set(i * STEP - ROAD_W / 2, 0.08, mid);
        scene.add(cW);
        var cE = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, curbLen), curbStrip);
        cE.position.set(i * STEP + ROAD_W / 2, 0.08, mid);
        scene.add(cE);

        // Mid-block dashed center lines — short dashes, equal gaps, skip the junction box.
        var dashLen = 0.95;
        var dashGap = 0.95;
        var dashPitch = dashLen + dashGap;
        var dashClear = ROAD_W * 0.55;
        var dashAlong0 = seg * STEP + dashClear + dashLen * 0.5;
        var dashAlong1 = (seg + 1) * STEP - dashClear - dashLen * 0.5;
        for (var dPos = dashAlong0; dPos <= dashAlong1 + 0.001; dPos += dashPitch) {
          var dashH = new THREE.Mesh(new THREE.BoxGeometry(dashLen, 0.03, 0.14), yellowMat);
          dashH.position.set(dPos, 0.055, i * STEP);
          scene.add(dashH);
          var dashV = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, dashLen), yellowMat);
          dashV.position.set(i * STEP, 0.055, dPos);
          scene.add(dashV);
        }
      }
    }

    // Corner sidewalk pads + zebra crossings at junctions.
    // Zebras sit on the sidewalk centerline and span the cross street (same offset as walkN/S/W/E).
    var walkOff = ROAD_W / 2 + WALK_W / 2;
    var zebraCount = 5;
    var zebraPitch = ROAD_W / zebraCount;
    var zebraThick = zebraPitch * 0.5;
    var zebraLen = WALK_W * 0.95;
    for (var ix = 0; ix <= 6; ix++) {
      for (var iz = 0; iz <= 6; iz++) {
        var cx = ix * STEP;
        var cz = iz * STEP;
        // Corner sidewalk pads around the intersection asphalt.
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (d) {
          if (ix === 0 && d[0] < 0) return;
          if (ix === 6 && d[0] > 0) return;
          if (iz === 0 && d[1] < 0) return;
          if (iz === 6 && d[1] > 0) return;
          var padC = new THREE.Mesh(new THREE.BoxGeometry(WALK_W * 1.05, 0.1, WALK_W * 1.05), (ix + iz) % 2 ? walkMat : walkAlt);
          padC.position.set(
            cx + d[0] * walkOff,
            0.06,
            cz + d[1] * walkOff
          );
          scene.add(padC);
        });
        for (var s = 0; s < zebraCount; s++) {
          var along = -ROAD_W / 2 + (s + 0.5) * zebraPitch;
          // North/south sidewalk line: cross the N–S road (walk east–west).
          if (iz > 0) {
            var shN = new THREE.Mesh(new THREE.BoxGeometry(zebraThick, 0.028, zebraLen), whiteMat);
            shN.position.set(cx + along, 0.052, cz - walkOff);
            scene.add(shN);
          }
          if (iz < 6) {
            var shS = new THREE.Mesh(new THREE.BoxGeometry(zebraThick, 0.028, zebraLen), whiteMat);
            shS.position.set(cx + along, 0.052, cz + walkOff);
            scene.add(shS);
          }
          // West/east sidewalk line: cross the E–W road (walk north–south).
          if (ix > 0) {
            var shW = new THREE.Mesh(new THREE.BoxGeometry(zebraLen, 0.028, zebraThick), whiteMat);
            shW.position.set(cx - walkOff, 0.052, cz + along);
            scene.add(shW);
          }
          if (ix < 6) {
            var shE = new THREE.Mesh(new THREE.BoxGeometry(zebraLen, 0.028, zebraThick), whiteMat);
            shE.position.set(cx + walkOff, 0.052, cz + along);
            scene.add(shE);
          }
        }
      }
    }

    // Generic World City and Countryside kit only (no crop fields).
    var parkX = 1;
    var parkY = 4;
    var commercialBuildings = [
      "glass-office-tower-948312", "office-block-4e168f", "mixed-use-corner-building-a68480",
      "mixed-use-infill-building-43fab7", "covered-market-hall-171a0a", "supermarket-95c320",
      "single-storey-shop-row-53d3b9", "petrol-station-9f44f3", "open-deck-car-park-7129fd"
    ];
    var residentialBuildings = [
      "apartment-tower-ceadb5", "mid-rise-apartment-slab-4b252b", "low-apartment-block-18d65d",
      "larger-detached-house-006295", "small-detached-house-36b4fa", "small-house-terrace-b34733",
      "school-teaching-block-db1772", "farmhouse-0c3d8a"
    ];
    var industrialBuildings = [
      "light-industrial-shed-4e2349", "open-sided-machine-shed-ca6577", "corrugated-grain-bin-5a86d5",
      "gabled-field-barn-cc6dd2", "open-deck-car-park-7129fd", "petrol-station-9f44f3",
      "timber-glasshouse-2b700a"
    ];
    var residentialBlocks = {
      "0,3": 1, "1,3": 1, "2,3": 1, "4,3": 1, "5,3": 1,
      "0,4": 1, "2,4": 1, "3,4": 1, "4,4": 1, "5,4": 1,
      "0,5": 1, "1,5": 1, "2,5": 1, "3,5": 1, "4,5": 1, "5,5": 1
    };
    var industrialBlocks = { "4,0": 1, "5,0": 1, "5,1": 1, "4,1": 1 };
    function blockZone(x, y) {
      var key = x + "," + y;
      if (residentialBlocks[key]) return "residential";
      if (industrialBlocks[key]) return "industrial";
      return "commercial";
    }
    var padSize = Math.max(4, LOT_W - 0.25);
    for (var py = 0; py < 6; py++) {
      for (var px = 0; px < 6; px++) {
        if (px === parkX && py === parkY) continue;
        var z = blockZone(px, py);
        var colors = z === "residential" ? lotYard : z === "industrial" ? lotIndustrial : lotPaved;
        var padMat = new THREE.MeshLambertMaterial({ color: colors[(px * 3 + py) % colors.length] });
        var pad = new THREE.Mesh(new THREE.BoxGeometry(padSize, 0.075, padSize), padMat);
        pad.position.set((px + 0.5) * STEP, 0.035, (py + 0.5) * STEP);
        scene.add(pad);
      }
    }
    function catalogFor(zone) {
      if (zone === "residential") return residentialBuildings;
      if (zone === "industrial") return industrialBuildings;
      return commercialBuildings;
    }
    var used = {};
    function pickBuilding(zone, x, y) {
      var bag = catalogFor(zone);
      for (var i = 0; i < bag.length; i++) {
        var id = bag[(x * 7 + y * 11 + i) % bag.length];
        if (!templates[id]) continue;
        if (used[id] && used[id] > 1 && i < bag.length - 1) continue;
        used[id] = (used[id] || 0) + 1;
        return id;
      }
      return bag[0];
    }
    // Forced landmarks (grid A1–F6: col A=0…F=5, row 1=y0). D3 bank; C1/D2 stores; D4 dealership; E2/F2 garages.
    var forcedBuildings = {
      "3,2": "classical-bank-04954e",
      "2,0": "supermarket-95c320",
      "3,1": "supermarket-95c320",
      "3,3": "auto-repair-garage-b91464",
      "4,1": "open-deck-car-park-7129fd",
      "5,1": "open-deck-car-park-7129fd"
    };
    // Rob targets read small vs people/cars — allow a fuller lot fill.
    var STORE_LOT_SCALE = 1.32;
    // Height-only stretch so stores read taller without growing the footprint.
    var STORE_HEIGHT_SCALE = 1.28;
    // Keep prior garage deck height after shrinking XZ to stay inside the lot (no road spill).
    var GARAGE_HEIGHT_KEEP = 1.9;
    for (var by = 0; by < 6; by++) {
      for (var bx = 0; bx < 6; bx++) {
        if (bx === parkX && by === parkY) continue;
        var zone = blockZone(bx, by);
        var forced = forcedBuildings[bx + "," + by];
        var id = forced || pickBuilding(zone, bx, by);
        var limit = cellLimit(1, BUILD_INNER, zone);
        if (id === "supermarket-95c320") {
          limit = { w: limit.w * STORE_LOT_SCALE, d: limit.d * STORE_LOT_SCALE };
        }
        if (isParkingGarage(id)) {
          // Footprint only — inset so decks stay on the pad, clear of sidewalk/road.
          limit = { w: limit.w * 0.9, d: limit.d * 0.9 };
        }
        // Same door/span fit path as every other lot so scale stays kit-consistent.
        var built = fitBuildingToLot(id, limit.w, limit.d);
        if (!built) continue;
        capBuildingHeight(built, isParkingGarage(id) ? 22 : zone === "commercial" ? 16 : zone === "industrial" ? 12 : 14);
        if (id === "supermarket-95c320") {
          built.scale.y *= STORE_HEIGHT_SCALE;
          built.userData.height *= STORE_HEIGHT_SCALE;
          built.updateMatrixWorld(true);
        }
        if (isParkingGarage(id)) {
          built.scale.y *= GARAGE_HEIGHT_KEEP;
          built.userData.height *= GARAGE_HEIGHT_KEEP;
          built.updateMatrixWorld(true);
        }
        tintBuilding(built, bx * 17 + by * 29);
        var anchor = parcelAnchor(bx, by, [0.5, 0.5], zone);
        built.position.set(anchor.x * STEP, 0, anchor.y * STEP);
        built.rotation.y = anchor.face;
        scene.add(built);
      }
    }
    // Light farm accents on a few residential edge lots (no crop fields).
    var farmBits = [
      { id: "allotment-hut-831a0c", x: 0.22, y: 5.22, span: 2.4, rot: 0.4 },
      { id: "timber-glasshouse-2b700a", x: 5.22, y: 5.28, span: 3.2, rot: -0.2 },
      { id: "round-hay-bale-5cb0b2", x: 0.78, y: 5.72, span: 1.1, rot: 0.6 },
      { id: "round-hay-bale-5cb0b2", x: 5.72, y: 4.78, span: 1.0, rot: -0.8 },
      { id: "farm-tractor-45750f", x: 5.28, y: 5.72, span: 2.6, rot: Math.PI / 2 },
      { id: "post-and-rail-fence-4062e2", x: 0.5, y: 5.88, span: 4.5, rot: 0 },
      { id: "post-and-rail-fence-4062e2", x: 5.5, y: 5.88, span: 4.5, rot: 0 },
      { id: "field-stone-wall-run-5330f4", x: 0.12, y: 4.5, span: 5.2, rot: Math.PI / 2 },
      { id: "hedgerow-run-7ffc62", x: 2.5, y: 5.86, span: 5.5, rot: 0 }
    ];
    farmBits.forEach(function (bit) {
      if (!templates[bit.id]) return;
      addStatic(bit.id, bit.x, bit.y, bit.span, "span", bit.rot);
    });
    // Neighborhood park (plaza, not farmland).
    var park = new THREE.Mesh(
      new THREE.BoxGeometry(padSize, 0.06, padSize),
      new THREE.MeshLambertMaterial({ color: 0x4f7a45 })
    );
    park.position.set((parkX + 0.5) * STEP, 0.07, (parkY + 0.5) * STEP);
    scene.add(park);
    addStatic("plaza-paving-tile-018b78", parkX + 0.5, parkY + 0.5, 6.5, "span", 0, 0.08);
    addStatic("slatted-park-bench-24b90b", parkX + 0.28, parkY + 0.3, 1.4, "span", Math.PI / 2);
    addStatic("slatted-park-bench-24b90b", parkX + 0.72, parkY + 0.3, 1.4, "span", -Math.PI / 2);
    addStatic("slatted-park-bench-24b90b", parkX + 0.5, parkY + 0.76, 1.4, "span", Math.PI);
    addStatic("orchard-fruit-tree-d008e3", parkX + 0.22, parkY + 0.22, 3.0, "height", 0.3);
    addStatic("orchard-fruit-tree-d008e3", parkX + 0.8, parkY + 0.24, 2.8, "height", 1.1);
    addStatic("orchard-fruit-tree-d008e3", parkX + 0.24, parkY + 0.78, 2.7, "height", 0.6);
    addStatic("street-litter-bin-005526", parkX + 0.62, parkY + 0.62, binSize(0.85), "height", 0.2);
    addStatic("schoolkid-da94c1", parkX + 0.58, parkY + 0.55, personHeight(1.55), "height", 0.8);
    addStatic("neighborhood-child-8cc5ac", parkX + 0.52, parkY + 0.48, personHeight(1.45), "height", -0.6);
    // Street decorations from the kit.
    for (var ty = 0; ty < 6; ty++) {
      for (var tx = 0; tx < 6; tx++) {
        if (tx === parkX && ty === parkY) continue;
        var curb = ROW_W * 0.5 / STEP;
        if ((tx + ty) % 2 === 0) addStatic("street-tree-with-guard-cb930a", tx + curb, ty + 1 - curb, 2.4 + ((tx + ty) % 3) * 0.12, "height", (tx % 4) * 0.35);
        else addStatic("slatted-park-bench-24b90b", tx + curb, ty + 1 - curb, 1.25, "span", Math.PI / 2);
        if ((tx + ty) % 3 === 0) addStatic("hedgerow-run-7ffc62", tx + 0.5, ty + 1 - curb, 2.4, "span", 0);
        if ((tx * 2 + ty) % 4 === 0) addStatic("recycling-and-refuse-bin-c39eae", tx + 1 - curb, ty + curb, binSize(1.05), "height", Math.PI);
        if ((tx + ty * 2) % 5 === 0) addStatic("street-litter-bin-005526", tx + 1 - curb, ty + 1 - curb * 1.2, binSize(0.85), "height", 0.3);
      }
    }
    var sw = (ROAD_W / 2 + WALK_W * 0.82) / STEP;
    for (var gx = 0; gx <= 6; gx++) {
      for (var gy = 0; gy <= 6; gy++) {
        if ((gx + gy) % 2 === 0) addStatic("contemporary-street-lamp-40e800", gx + sw, gy + sw, 3.4, "height", 0);
        if ((gx + gy) % 3 === 0) addStatic("traffic-light-pole-1d24fa", gx - sw, gy + sw, 2.8, "height", 0);
        if ((gx * 3 + gy) % 4 === 0) addStatic("steel-bollard-78e602", gx + sw, gy - sw, 0.7, "height", 0);
        if ((gx + gy * 2) % 5 === 0) addStatic("street-litter-bin-005526", gx - sw, gy - sw, binSize(0.8), "height", 0);
        if ((gx + gy) % 4 === 1) addStatic("road-sign-post-e35b18", gx + sw, gy - sw, 2.2, "height", (gx % 2) * Math.PI / 2);
        if ((gx + gy) % 5 === 2) addStatic("recycling-and-refuse-bin-c39eae", gx - sw, gy + sw, binSize(1.0), "height", 0.2);
      }
    }
    // Bus shelters: mid-block, fully on the walk (inset past asphalt), long axis along the curb.
    // Keep clear of A3 NW (near x=0, y=2) where an earlier placement sat in the roadway.
    var busSw = (ROAD_W / 2 + WALK_W * 0.72) / STEP;
    // E–W road at y=3, south sidewalk, mid block C4 (x 2–3).
    addStatic("bus-stop-shelter-3355c2", 2.5, 3 + busSw, 2.0, "span", 0);
    // N–S road at x=5, west sidewalk, mid between y=2 and y=3.
    addStatic("bus-stop-shelter-3355c2", 5 - busSw, 2.5, 2.0, "span", Math.PI / 2);
    addStatic("parked-bicycle-d07a59", 2.28, 1.18, 1.15, "span", 0.2);
    addStatic("parked-bicycle-d07a59", 5.12, 3.86, 1.1, "span", 1.2);
    addStatic("single-deck-city-bus-397d79", 2.5, 0.22, vehicleSize(5.0), "span", Math.PI / 2);
    addStatic("box-truck-7ac56a", 5.22, 0.5, vehicleSize(4.2), "span", 0);
    addStatic("delivery-van-84f155", 0.22, 4.5, vehicleSize(3.6), "span", 0);
    addStatic("saloon-car-06e7d9", 4.5, 0.22, vehicleSize(3.4), "span", Math.PI / 2);
    addStatic("small-hatchback-car-7e8ab3", 6.22, 4.5, vehicleSize(3.3), "span", 0);
    addStatic("wind-turbine-0f2526", 5.78, 0.22, 9.5, "height", 0.2);
    addStatic("lattice-power-pylon-7d26a5", 4.82, 0.18, 7.5, "height", 0.1);
    addStatic("car-park-tile-0fddaa", 5.5, 1.5, 6.0, "span", 0, 0.05);
    addStatic("delivery-courier-327e30", 2.18, 3.55, personHeight(2.15), "height", 0.4);
    addStatic("shopper-d3208f", 3.18, 2.62, personHeight(2.05), "height", 1.2);
    addStatic("commuter-381e7f", 0.34, 2.05, personHeight(2.1), "height", -0.3);
    addStatic("schoolkid-da94c1", 2.05, 1.28, personHeight(1.6), "height", 0.7);
  }
  function actor(key, model, target, mode) {
    if (actors[key] && actors[key].userData.model === model) return actors[key];
    if (actors[key]) {
      if (actors[key].userData.mixer) actors[key].userData.mixer.stopAllAction();
      scene.remove(actors[key]);
    }
    var item = instance(model, target, mode);
    item.userData.model = model;
    scene.add(item);
    actors[key] = item;
    return item;
  }

  function yawFromFacing(face) {
    return Math.PI / 2 - (face || 0);
  }

  function place(key, model, target, mode, x, y, face) {
    var item = actor(key, model, target, mode);
    item.visible = true;
    var groundY;
    if (item.userData.person) {
      var wantY = groundHeightAt(x, y);
      // Blend curb steps so walking on/off the sidewalk reads as a step, not a pop or float.
      if (item.userData._groundY === undefined) item.userData._groundY = wantY;
      else {
        var dy = wantY - item.userData._groundY;
        if (Math.abs(dy) < 0.0005) item.userData._groundY = wantY;
        else item.userData._groundY += dy * 0.5;
      }
      groundY = item.userData._groundY;
    } else {
      groundY = ROAD_TOP + 0.02;
    }
    item.position.set(x * STEP, groundY, y * STEP);
    if (face !== undefined) item.rotation.y = yawFromFacing(face);
    return item;
  }

  function hideMissing(prefix, keep) {
    Object.keys(actors).forEach(function (key) {
      if (key.indexOf(prefix) === 0 && !keep[key]) actors[key].visible = false;
    });
  }

  function viewOf(entity) {
    return {
      x: entity.vx === undefined ? entity.x : entity.vx,
      y: entity.vy === undefined ? entity.y : entity.vy
    };
  }

  function sync(state) {
    if (!ready) return;
    var keep = {};
    var you = viewOf(state.player);
    var insideStore = !!state.player.inStore;
    if (state.player.shape === "square") place("player", "saloon-car-06e7d9", vehicleSize(4.6), "span", you.x, you.y, state.player.facing);
    else place("player", "slot-tourist-08b37d", personHeight(1.85), "height", you.x, you.y, state.player.facing);
    if (actors.player) actors.player.visible = !insideStore;
    var breaking = !!(state.player.breakIn && state.player.shape !== "square");
    var digging = !!(state.player.digTrash && state.player.shape !== "square");
    if (actors.player) {
      // One-shot fix for spines already warped by the old dig lean.
      if (!actors.player.userData._spineSanitized) {
        resetSpineBones(actors.player);
        actors.player.rotation.x = 0;
        actors.player.rotation.z = 0;
        actors.player.userData._spineSanitized = true;
      }
      actors.player.userData.breakIn = breaking;
      actors.player.userData.breakTarget = breaking && state.player.breakJob && state.player.breakJob.spot
        ? { x: state.player.breakJob.spot.x, y: state.player.breakJob.spot.y }
        : null;
      actors.player.userData.digTrash = digging;
      actors.player.userData.digTarget = digging && state.player.digJob && state.player.digJob.bin
        ? { x: state.player.digJob.bin.x, y: state.player.digJob.bin.y }
        : null;
      if (!digging) clearDigPose(actors.player);
    }
    setLocomotion(actors.player, state.player.shape !== "square" && !breaking && !digging && !insideStore && isMoving(state.player), "run");
    followCamera(state);
    if (!marker) {
      marker = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.62, 32),
        new THREE.MeshBasicMaterial({ color: 0x2de2e6, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
      );
      marker.rotation.x = -Math.PI / 2;
      scene.add(marker);
      var glow = new THREE.PointLight(0x2de2e6, 0.9, 4);
      glow.name = "player-glow";
      scene.add(glow);
    }
    marker.visible = !insideStore;
    marker.position.set(you.x * STEP, groundHeightAt(you.x, you.y) + 0.02, you.y * STEP);
    var glowLight = scene.getObjectByName("player-glow");
    if (glowLight) {
      glowLight.visible = !insideStore;
      glowLight.position.set(you.x * STEP, personHeight(3.2), you.y * STEP);
    }
    state.people.forEach(function (person, i) {
      var key = "person-" + i;
      if (person.hp !== undefined && person.hp <= 0) {
        if (actors[key]) actors[key].visible = false;
        return;
      }
      keep[key] = true;
      var spot = viewOf(person);
      var walkers = ["shopper-d3208f", "commuter-381e7f", "delivery-courier-327e30", "schoolkid-da94c1", "neighborhood-child-8cc5ac", "doorman-3f2e09"];
      var model = person.kind === "hostile"
        ? (person.shape === "square" ? "saloon-car-06e7d9" : "graffiti-artist-2deb3d")
        : walkers[i % walkers.length];
      if (person.kind !== "hostile" && person.shape === "square") model = i % 2 === 0 ? "small-hatchback-car-7e8ab3" : "saloon-car-06e7d9";
      var walkHeight = personHeight(model === "schoolkid-da94c1" || model === "neighborhood-child-8cc5ac" ? 1.7 : 2.25);
      place(key, model, person.shape === "square" ? vehicleSize(3.6) : walkHeight, person.shape === "square" ? "span" : "height", spot.x, spot.y, person.facing);
      setLocomotion(actors[key], person.shape !== "square" && isMoving(person));
    });
    hideMissing("person-", keep);
    keep = {};
    state.cops.forEach(function (cop, i) {
      var key = "cop-" + i;
      if (cop.hp <= 0) {
        if (actors[key]) actors[key].visible = false;
        return;
      }
      keep[key] = true;
      var spot = viewOf(cop);
      place(key, "police-officer-1cc379", personHeight(2.35), "height", spot.x, spot.y, cop.facing);
      setLocomotion(actors[key], isMoving(cop));
    });
    hideMissing("cop-", keep);
    place("east", "street-vendor-139de3", personHeight(2.3), "height", state.dealers.east.x, state.dealers.east.y, state.dealers.east.facing !== undefined ? state.dealers.east.facing : Math.PI);
    setLocomotion(actors.east, false);
    place("west", "delivery-van-84f155", vehicleSize(3.9), "span", state.dealers.west.x, state.dealers.west.y, state.dealers.west.facing !== undefined ? state.dealers.west.facing : 0);
    place("arms", "pit-boss-234a94", personHeight(2.3), "height", state.dealers.arms.x, state.dealers.arms.y, state.dealers.arms.facing !== undefined ? state.dealers.arms.facing : Math.PI);
    setLocomotion(actors.arms, false);
    place("jerry", "doorman-3f2e09", personHeight(2.3), "height", state.jerry.x, state.jerry.y, Math.PI);
    setLocomotion(actors.jerry, false);
    if (state.cartel.hp > 0) {
      var cartel = viewOf(state.cartel);
      if ((state.cartel.shape || "square") === "circle") place("cartel", "graffiti-artist-2deb3d", personHeight(2.3), "height", cartel.x, cartel.y, state.cartel.facing);
      else place("cartel", "box-truck-7ac56a", vehicleSize(4.0), "span", cartel.x, cartel.y, state.cartel.facing);
      setLocomotion(actors.cartel, (state.cartel.shape || "square") === "circle" && isMoving(state.cartel));
    } else if (actors.cartel) actors.cartel.visible = false;
    var cars = ["saloon-car-06e7d9", "small-hatchback-car-7e8ab3", "delivery-van-84f155", "saloon-car-06e7d9", "small-hatchback-car-7e8ab3"];
    state.parked.forEach(function (spot, i) {
      place("parked-" + i, cars[i % cars.length], vehicleSize(3.5), "span", spot.x, spot.y, spot.facing !== undefined ? spot.facing : Math.PI / 2);
    });
    if (!state.car.taken) place("white-car", "saloon-car-06e7d9", vehicleSize(3.7), "span", state.car.x, state.car.y, state.car.facing !== undefined ? state.car.facing : 0);
    else if (actors["white-car"]) actors["white-car"].visible = false;
  }

  var lastW = 0;
  var lastH = 0;
  var lastFollow = null;
  var follow = { x: 0, y: 3.5, z: 0, lx: 0, ly: 2.1, lz: 0, face: 0, ready: false, at: 0 };
  var sight = null;
  function clearCamera(px, pz, desired) {
    if (!sight) sight = new THREE.Raycaster();
    var from = new THREE.Vector3(px, personHeight(2.35), pz);
    // If the player is clipped inside a large prop (van/truck), lift the camera pivot out.
    Object.keys(actors).forEach(function (key) {
      var act = actors[key];
      if (!act || !act.visible || act === actors.player || act === marker) return;
      if (act.userData && act.userData.person) return;
      var dx = act.position.x - px;
      var dz = act.position.z - pz;
      if (Math.hypot(dx, dz) < 3.2) {
        from.y = Math.max(from.y, personHeight(3.4));
        desired.y = Math.max(desired.y, personHeight(3.8));
      }
    });
    var dir = desired.clone().sub(from);
    var len = dir.length();
    if (len < 0.2) return desired;
    dir.multiplyScalar(1 / len);
    sight.set(from, dir);
    sight.near = 0.55;
    sight.far = len;
    var hits = sight.intersectObjects(scene.children, true);
    for (var i = 0; i < hits.length; i++) {
      var owner = hits[i].object;
      var skip = false;
      while (owner) {
        if (owner === actors.player || owner === marker) { skip = true; break; }
        owner = owner.parent;
      }
      if (skip || hits[i].object.geometry && hits[i].object.geometry.type === "RingGeometry") continue;
      if (hits[i].distance < len - 0.12) {
        var pulled = from.clone().add(dir.clone().multiplyScalar(Math.max(1.55, hits[i].distance - 0.38)));
        pulled.y = Math.max(personHeight(1.7), pulled.y);
        return pulled;
      }
      break;
    }
    return desired;
  }
  var topDown = false;
  function setTopDown(on) {
    topDown = !!on;
    follow.ready = false;
    if (lastFollow) followCamera(lastFollow);
    return topDown;
  }
  function snapFollow() {
    follow.ready = false;
    if (lastFollow) followCamera(lastFollow);
  }
  function followCamera(state) {
    if (!camera || !state || !state.player) return;
    lastFollow = state;
    var you = viewOf(state.player);
    var targetFace = state.player.facing || 0;
    var now = performance.now();
    var dt = follow.at ? Math.min(0.05, (now - follow.at) / 1000) : 0.016;
    follow.at = now;
    var desired;
    var lookX;
    var lookY;
    var lookZ;
    if (topDown) {
      var cx = STEP * 3;
      var cz = STEP * 3;
      // Noticeable 3D tip: camera low and toward +Z (map bottom); top (-Z) falls away.
      // Undo to flat: `new THREE.Vector3(cx, STEP * 7.4, cz + 0.02)` and lookZ = cz.
      desired = new THREE.Vector3(cx, STEP * 6.0, cz + STEP * 5.2);
      lookX = cx;
      lookY = 0;
      lookZ = cz - STEP * 0.8;
    } else if (state.player.storeView) {
      var sv = state.player.storeView;
      desired = new THREE.Vector3(sv.x * STEP, sv.h, sv.y * STEP);
      lookX = sv.lx * STEP;
      lookY = sv.lh;
      lookZ = sv.ly * STEP;
    } else {
      if (!follow.ready) follow.face = targetFace;
      else {
        var turn = targetFace - follow.face;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        follow.face += turn * (1 - Math.exp(-dt * 10));
      }
      var face = follow.face;
      var fx = Math.cos(face);
      var fz = Math.sin(face);
      var rx = fz;
      var rz = -fx;
      var driving = state.player.shape === "square";
      var breaking = !!(state.player.breakIn && !driving);
      var digging = !!(state.player.digTrash && !driving);
      var busy = breaking || digging;
      var dist = driving ? 6.6 : busy ? 3.6 : 2.35;
      var height = driving ? 5.1 : busy ? 2.55 : 1.55;
      var shoulder = driving ? 1.8 : busy ? 1.55 : 0.45;
      var px = you.x * STEP;
      var pz = you.y * STEP;
      // While pacing / chasing the cartel, stay on the player but aim the lens at the van.
      var watchCartel = !!(state.player.followCartel && state.cartel && (state.cartel.hp === undefined || state.cartel.hp > 0));
      if (watchCartel) {
        var van = viewOf(state.cartel);
        var vx = van.x * STEP;
        var vz = van.y * STEP;
        var dx = vx - px;
        var dz = vz - pz;
        var span = Math.hypot(dx, dz) || 1;
        var tx = dx / span;
        var tz = dz / span;
        var sx = tz;
        var sz = -tx;
        desired = new THREE.Vector3(px - tx * dist + sx * shoulder, height, pz - tz * dist + sz * shoulder);
        desired = clearCamera(px, pz, desired);
        lookX = vx;
        lookY = driving ? 2.35 : personHeight(2.15);
        lookZ = vz;
      } else {
        desired = new THREE.Vector3(px - fx * dist + rx * shoulder, height, pz - fz * dist + rz * shoulder);
        desired = clearCamera(px, pz, desired);
        lookX = px + fx * (busy ? 1.1 : 2.1) + rx * (busy ? 0.35 : 0.12);
        lookY = driving ? 2.1 : busy ? personHeight(2.05) : personHeight(2.25);
        lookZ = pz + fz * (busy ? 1.1 : 2.1) + rz * (busy ? 0.35 : 0.12);
      }
    }
    if (!follow.ready) {
      follow.x = desired.x;
      follow.y = desired.y;
      follow.z = desired.z;
      follow.lx = lookX;
      follow.ly = lookY;
      follow.lz = lookZ;
      follow.ready = true;
    } else {
      var blend = 1 - Math.exp(-dt * (topDown ? 8 : 10));
      follow.x += (desired.x - follow.x) * blend;
      follow.y += (desired.y - follow.y) * blend;
      follow.z += (desired.z - follow.z) * blend;
      follow.lx += (lookX - follow.lx) * blend;
      follow.ly += (lookY - follow.ly) * blend;
      follow.lz += (lookZ - follow.lz) * blend;
    }
    camera.position.set(follow.x, follow.y, follow.z);
    camera.lookAt(follow.lx, follow.ly, follow.lz);
    camera.updateMatrixWorld();
  }
  function resize(width, height) {
    if (!renderer) return;
    lastW = width;
    lastH = height;
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(height, 1);
    camera.updateProjectionMatrix();
    if (lastFollow) followCamera(lastFollow);
  }

  function render() {
    if (!ready || !renderer) return;
    var canvas = renderer.domElement;
    if (canvas.width !== lastW || canvas.height !== lastH) resize(canvas.width, canvas.height);
    var now = performance.now();
    var dt = animClock ? Math.min(0.05, (now - animClock) / 1000) : 0.016;
    animClock = now;
    for (var i = animating.length - 1; i >= 0; i--) {
      var wrap = animating[i];
      if (!wrap.parent) {
        if (wrap.userData.mixer) wrap.userData.mixer.stopAllAction();
        animating.splice(i, 1);
        continue;
      }
      if (wrap.userData.mixer) wrap.userData.mixer.update(dt);
      if (wrap.userData.digTrash) applyDigPose(wrap, dt);
      else if (wrap.userData.breakIn) applyBreakInPose(wrap, dt);
      else {
        wrap.userData.breakInT = 0;
        wrap.userData.breakPose = null;
        wrap.userData.breakBendSign = undefined;
        wrap.userData.breakAxisFix = undefined;
        clearDigPose(wrap);
      }
    }
    if (lastFollow) followCamera(lastFollow);
    renderer.render(scene, camera);
  }

  function project(gx, gy, lift, width, height) {
    var v = new THREE.Vector3(gx * STEP, lift || 0, gy * STEP);
    v.project(camera);
    return {
      x: (v.x * 0.5 + 0.5) * width,
      y: (-v.y * 0.5 + 0.5) * height,
      visible: v.z > -1 && v.z < 1
    };
  }

  function screenToGrid(px, py, width, height) {
    if (!ready) return null;
    var ndc = new THREE.Vector2((px / width) * 2 - 1, -(py / height) * 2 + 1);
    var ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    var hit = new THREE.Vector3();
    var plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    if (!ray.ray.intersectPlane(plane, hit)) return null;
    return { x: hit.x / STEP, y: hit.z / STEP };
  }

  function paintSky() {
    var sky = document.createElement("canvas");
    sky.width = 720;
    sky.height = 720;
    var g = sky.getContext("2d");
    var grad = g.createLinearGradient(0, 0, 0, 720);
    grad.addColorStop(0, "#0b1730");
    grad.addColorStop(0.55, "#070e1c");
    grad.addColorStop(1, "#03060d");
    g.fillStyle = grad;
    g.fillRect(0, 0, 720, 720);
    var seed = 23;
    function rnd() {
      seed = (seed * 48271) % 2147483647;
      return (seed - 1) / 2147483646;
    }
    for (var i = 0; i < 320; i++) {
      var x = rnd() * 720;
      var y = rnd() * 720;
      var bright = 0.4 + rnd() * 0.6;
      var size = rnd() < 0.07 ? 1.8 : rnd() < 0.28 ? 1.15 : 0.7;
      g.fillStyle = rnd() < 0.18 ? "rgba(186, 214, 255, " + bright.toFixed(2) + ")" : "rgba(255, 255, 255, " + bright.toFixed(2) + ")";
      g.fillRect(x, y, size, size);
    }
    var map = document.getElementById("map");
    if (map) {
      map.style.backgroundColor = "#040814";
      map.style.backgroundImage = "url(" + sky.toDataURL("image/png") + ")";
      map.style.backgroundSize = "cover";
      map.style.backgroundPosition = "center";
    }
  }

  function start() {
    canvas3d = document.getElementById("city3d");
    if (!canvas3d || !window.THREE || !window.CITY_MODELS) { failed = true; return; }
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas3d, antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setClearColor(0x000000, 0);
      paintSky();
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(58, 1, 0.08, 650);
      scene.add(new THREE.AmbientLight(0xb0bccf, 0.55));
      scene.add(new THREE.HemisphereLight(0xe8eef8, 0x4a4555, 1.7));
      var sun = new THREE.DirectionalLight(0xfff2d8, 1.55);
      sun.position.set(20, 40, 12);
      scene.add(sun);
      Object.keys(window.CITY_MODELS).forEach(function (id) {
        templates[id] = parseModel(decode(window.CITY_MODELS[id]));
      });
      buildCity();
      ready = true;
      canvas3d.style.display = "block";
    } catch (err) {
      failed = true;
      ready = false;
      if (canvas3d) canvas3d.style.display = "none";
      if (window.console) console.error(err);
    }
  }


  window.CityView = {
    get ready() { return ready; },
    get failed() { return failed; },
    get topDown() { return topDown; },
    setTopDown: setTopDown,
    snapFollow: snapFollow,
    resize: resize,
    sync: sync,
    render: render,
    project: project,
    screenToGrid: screenToGrid,
    getTrashBins: function () { return trashBins.slice(); },
    show: function (on) {
      if (canvas3d) canvas3d.style.display = on && ready ? "block" : "none";
      var toggle = document.getElementById("view-toggle");
      if (toggle) {
        if (on && ready) toggle.removeAttribute("hidden");
        else toggle.setAttribute("hidden", "");
      }
    }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
