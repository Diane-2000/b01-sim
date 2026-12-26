(function (global) {
  'use strict';

  const C = global.B01_SIM.CONST;

  // 生成径向柔和光晕贴图（用于护理头正面强发光泛光效果）
  function makeRadialGlowTexture(rgbStr) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0.0, `rgba(255,255,255,0.95)`);
    g.addColorStop(0.28, `rgba(${rgbStr},0.85)`);
    g.addColorStop(0.65, `rgba(${rgbStr},0.32)`);
    g.addColorStop(1.0, `rgba(${rgbStr},0.0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  // 生成柔和体积光柱渐变贴图（从端面向上渐隐）
  function makeBeamTexture(rgbStr) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 128, 0, 0);
    g.addColorStop(0.0, `rgba(${rgbStr},0.55)`);
    g.addColorStop(0.35, `rgba(${rgbStr},0.22)`);
    g.addColorStop(1.0, `rgba(${rgbStr},0.0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 128);
    return new THREE.CanvasTexture(c);
  }

  // 构建一体成型流线型金属主机机身（单网格放样，从手柄底部顺滑弯曲至前倾 29° 颈口，彻底消除拼接锯齿与穿模）
  function buildUnibodyHandleGeometry() {
    const radialSegs = 56;
    const rings = [];

    // 1. 下半段直柄（y: 0 -> 2.42，半径从 0.39 顺滑微扩至 0.515）
    const straightProfile = [
      { y: 0.00, r: 0.36 },
      { y: 0.05, r: 0.39 },
      { y: 0.20, r: 0.41 },
      { y: 0.70, r: 0.43 },
      { y: 1.30, r: 0.46 },
      { y: 1.90, r: 0.49 },
      { y: 2.42, r: 0.515 }
    ];
    straightProfile.forEach(p => {
      rings.push({ cy: p.y, cz: 0, a: 0, r: p.r });
    });

    // 2. 顺滑圆弧弯曲颈部（18 环，弯角 0 -> 0.50 rad ≈ 28.6°，与直柄 C1 相切）
    const bendR = 1.10;
    const maxAngle = 0.50;
    const bendSteps = 18;
    for (let i = 1; i <= bendSteps; i++) {
      const t = i / bendSteps;
      const a = t * maxAngle;
      const cy = 2.42 + bendR * Math.sin(a);
      const cz = bendR * (1 - Math.cos(a));
      const r = 0.515 + (0.562 - 0.515) * (t * t * (3 - 2 * t));
      rings.push({ cy, cz, a, r });
    }

    // 3. 顶部倾斜接口短直段 + 倒角收口
    const last = rings[rings.length - 1];
    const dirY = Math.cos(maxAngle);
    const dirZ = Math.sin(maxAngle);
    const tipSteps = [
      { d: 0.08, r: 0.565 },
      { d: 0.16, r: 0.565 },
      { d: 0.19, r: 0.545 }
    ];
    tipSteps.forEach(s => {
      rings.push({
        cy: last.cy + dirY * s.d,
        cz: last.cz + dirZ * s.d,
        a: maxAngle,
        r: s.r
      });
    });

    const endRing = rings[rings.length - 1];

    // 生成连续无缝三角网格
    const positions = [];
    const indices = [];
    const ringStride = radialSegs + 1;

    rings.forEach(rg => {
      const sinA = Math.sin(rg.a);
      const cosA = Math.cos(rg.a);
      for (let j = 0; j <= radialSegs; j++) {
        const phi = (j / radialSegs) * Math.PI * 2;
        const cp = Math.cos(phi);
        const sp = Math.sin(phi);
        const vx = rg.r * cp;
        const vy = rg.cy - rg.r * sp * sinA;
        const vz = rg.cz + rg.r * sp * cosA;
        positions.push(vx, vy, vz);
      }
    });

    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = i * ringStride;
      const r1 = (i + 1) * ringStride;
      for (let j = 0; j < radialSegs; j++) {
        const a = r0 + j;
        const b = r0 + j + 1;
        const c = r1 + j;
        const d = r1 + j + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    // 底部与顶部封盖
    const botCenterIdx = positions.length / 3;
    positions.push(0, 0, 0);
    for (let j = 0; j < radialSegs; j++) {
      indices.push(botCenterIdx, j, j + 1);
    }

    const topCenterIdx = positions.length / 3;
    positions.push(0, endRing.cy, endRing.cz);
    const topRingStart = (rings.length - 1) * ringStride;
    for (let j = 0; j < radialSegs; j++) {
      indices.push(topCenterIdx, topRingStart + j + 1, topRingStart + j);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    return {
      geometry: geo,
      endY: endRing.cy,
      endZ: endRing.cz,
      endAngle: maxAngle
    };
  }

  // 生成按键圆环图标贴图（S1 电源符号 / S2 档位三横线）
  function makeButtonTexture(isPower) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1b2029';
    ctx.fillRect(0, 0, 128, 128);

    // 细腻金属白外圈
    ctx.strokeStyle = 'rgba(235, 242, 255, 0.85)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.translate(64, 64);
    ctx.rotate(-Math.PI / 2);
    ctx.translate(-64, -64);

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    if (isPower) {
      ctx.beginPath();
      ctx.arc(64, 68, 22, -Math.PI * 0.28, Math.PI * 1.28);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(64, 38);
      ctx.lineTo(64, 62);
      ctx.stroke();
    } else {
      // S2 档位键图标（三道渐变横杠）
      const ys = [46, 64, 82];
      const ws = [26, 38, 48];
      ys.forEach((y, i) => {
        ctx.beginPath();
        ctx.moveTo(64 - ws[i] / 2, y);
        ctx.lineTo(64 + ws[i] / 2, y);
        ctx.stroke();
      });
    }
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }

  // 构建 3 款高精致度工业级护理头 3D 模型（严格还原参考图轮廓、倒角、光学透镜、电极与散热孔细节）
  function buildHeadMesh(headId) {
    const group = new THREE.Group();
    group.userData.headId = headId;

    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.90,
      roughness: 0.16
    });
    const satinMetalMat = new THREE.MeshStandardMaterial({
      color: 0xdbe2ec,
      metalness: 0.80,
      roughness: 0.24
    });
    const ventMat = new THREE.MeshStandardMaterial({
      color: 0x10151e,
      metalness: 0.2,
      roughness: 0.8
    });

    // 底部通用旋转卡扣背板装饰（放在桌面展台时侧面/底部更精致）
    const bottomCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.49, 0.45, 0.04, 40),
      new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 0.25, roughness: 0.4 })
    );
    bottomCap.position.y = 0.02;
    group.add(bottomCap);

    // 通用高光流线镀铬桶身（LatheGeometry 带底部收腰与顶部圆润倒角）
    function makeRoundedChromeBarrel() {
      const pts = [
        new THREE.Vector2(0.45, 0.02),
        new THREE.Vector2(0.51, 0.06),
        new THREE.Vector2(0.57, 0.18),
        new THREE.Vector2(0.615, 0.34),
        new THREE.Vector2(0.625, 0.48),
        new THREE.Vector2(0.612, 0.54)
      ];
      const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 52), chromeMat);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    }

    // 通用精致 SMD 灯珠贴片（金属底座 + 中心发光荧光芯）
    function makeSmdLed(coreColor, emissiveColor) {
      const g = new THREE.Group();
      const pkg = new THREE.Mesh(
        new THREE.BoxGeometry(0.072, 0.016, 0.072),
        new THREE.MeshStandardMaterial({ color: 0xfff7ed, roughness: 0.35, metalness: 0.1 })
      );
      const dieMat = new THREE.MeshStandardMaterial({
        color: coreColor,
        emissive: emissiveColor,
        emissiveIntensity: 0.08,
        roughness: 0.18
      });
      const die = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.022, 0.052), dieMat);
      die.position.y = 0.004;
      g.add(pkg, die);
      return { mesh: g, mat: dieMat };
    }

    const refs = {
      leds: [],
      glowLight: null,
      haloMat: null,
      beamMat: null,
      emsGlowMat: null,
      emsHaloMats: [],
      faceMat: null,
      coolPlateMat: null
    };

    // 给护理头添加正面叠加泛光盘 + 向前投射的柔和体积光束（1/2/3 档亮度肉眼立判）
    function attachOpticalGlow(rgbStr, hexColor, faceY) {
      const haloMat = new THREE.MeshBasicMaterial({
        map: makeRadialGlowTexture(rgbStr),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 1.48), haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = faceY + 0.04;
      halo.raycast = () => {};
      group.add(halo);
      refs.haloMat = haloMat;

      const beamMat = new THREE.MeshBasicMaterial({
        map: makeBeamTexture(rgbStr),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 0.56, 1.45, 36, 1, true), beamMat);
      beam.position.y = faceY + 0.74;
      beam.raycast = () => {};
      group.add(beam);
      refs.beamMat = beamMat;

      const light = new THREE.PointLight(hexColor, 0, 8.5);
      light.position.set(0, faceY + 0.55, 0);
      group.add(light);
      refs.glowLight = light;
    }

    if (headId === C.HEAD_1) {
      // ==================== 头 1：红光 630 + 近红外 850 + 42℃温热 ====================
      group.add(makeRoundedChromeBarrel());

      // 金属饰圈倒角
      const chromeTrim = new THREE.Mesh(new THREE.TorusGeometry(0.614, 0.018, 14, 52), chromeMat);
      chromeTrim.rotation.x = Math.PI / 2;
      chromeTrim.position.y = 0.535;
      group.add(chromeTrim);

      // 内部浅粉红光学反射碗底盘 + 中心微凹传感环
      const dish = new THREE.Mesh(
        new THREE.CylinderGeometry(0.575, 0.575, 0.03, 48),
        new THREE.MeshStandardMaterial({ color: 0xe29aa0, roughness: 0.38, metalness: 0.08 })
      );
      dish.position.y = 0.545;
      group.add(dish);

      const centerRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.072, 0.014, 12, 28),
        new THREE.MeshStandardMaterial({ color: 0xc97b82, roughness: 0.4 })
      );
      centerRing.rotation.x = Math.PI / 2;
      centerRing.position.y = 0.562;
      group.add(centerRing);

      // 两圈同心圆 28 颗精致 SMD 灯珠（外圈 18 颗 + 内圈 10 颗）
      const rings = [{ r: 0.445, n: 18 }, { r: 0.245, n: 10 }];
      rings.forEach(ring => {
        for (let i = 0; i < ring.n; i++) {
          const ang = (i / ring.n) * Math.PI * 2;
          const smd = makeSmdLed(0xffb74d, 0xff1e27);
          smd.mesh.position.set(Math.cos(ang) * ring.r, 0.565, Math.sin(ang) * ring.r);
          smd.mesh.rotation.y = -ang;
          group.add(smd.mesh);
          refs.leds.push(smd.mat);
        }
      });

      // 宝石红高透弧边亚克力光学透镜罩（带 clearcoat 镜面反光）
      const lensMat = new THREE.MeshPhysicalMaterial({
        color: 0xd93848,
        emissive: 0x3b060c,
        emissiveIntensity: 0.16,
        roughness: 0.07,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        transparent: true,
        opacity: 0.48
      });
      refs.faceMat = lensMat;
      const lensRim = new THREE.Mesh(new THREE.TorusGeometry(0.595, 0.036, 16, 52), lensMat);
      lensRim.rotation.x = Math.PI / 2;
      lensRim.position.y = 0.578;
      group.add(lensRim);

      const lensTop = new THREE.Mesh(new THREE.CylinderGeometry(0.595, 0.618, 0.06, 48), lensMat);
      lensTop.position.y = 0.58;
      group.add(lensTop);

      attachOpticalGlow('255, 40, 55', 0xff2438, 0.61);

    } else if (headId === C.HEAD_2) {
      // ==================== 头 2：红光 630 + EMS 微电流 ====================
      group.add(makeRoundedChromeBarrel());

      const chromeTrim = new THREE.Mesh(new THREE.TorusGeometry(0.614, 0.018, 14, 52), chromeMat);
      chromeTrim.rotation.x = Math.PI / 2;
      chromeTrim.position.y = 0.535;
      group.add(chromeTrim);

      // 内部红光反射底盘
      const dish = new THREE.Mesh(
        new THREE.CylinderGeometry(0.575, 0.575, 0.03, 48),
        new THREE.MeshStandardMaterial({ color: 0xd88c92, roughness: 0.36, metalness: 0.08 })
      );
      dish.position.y = 0.545;
      group.add(dish);

      // 16 颗外圈与交叉红光 SMD 灯珠
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const smd = makeSmdLed(0xffb74d, 0xff1e27);
        smd.mesh.position.set(Math.cos(ang) * 0.47, 0.564, Math.sin(ang) * 0.47);
        smd.mesh.rotation.y = -ang;
        group.add(smd.mesh);
        refs.leds.push(smd.mat);
      }

      // 宝石红高透亚克力透镜
      const lensMat = new THREE.MeshPhysicalMaterial({
        color: 0xd13644,
        emissive: 0x35060b,
        emissiveIntensity: 0.15,
        roughness: 0.08,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        transparent: true,
        opacity: 0.50
      });
      refs.faceMat = lensMat;
      const lensTop = new THREE.Mesh(new THREE.CylinderGeometry(0.595, 0.618, 0.06, 48), lensMat);
      lensTop.position.y = 0.58;
      group.add(lensTop);

      // 4 颗精雕镜面镀金 EMS 电极柱（LatheGeometry 圆润倒角顶面 + 底座金属环 + 贴肤电脉冲光环）
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xf6d374,
        metalness: 0.94,
        roughness: 0.14,
        emissive: 0x000000,
        emissiveIntensity: 0
      });
      refs.emsGlowMat = goldMat;

      const postPts = [
        new THREE.Vector2(0.00, 0.00),
        new THREE.Vector2(0.165, 0.00),
        new THREE.Vector2(0.158, 0.04),
        new THREE.Vector2(0.150, 0.18),
        new THREE.Vector2(0.138, 0.215),
        new THREE.Vector2(0.095, 0.232),
        new THREE.Vector2(0.00, 0.236)
      ];
      const postGeo = new THREE.LatheGeometry(postPts, 32);

      const postPos = [
        [0.245, 0.245], [-0.245, 0.245], [0.245, -0.245], [-0.245, -0.245]
      ];
      postPos.forEach(([px, pz]) => {
        const post = new THREE.Mesh(postGeo, goldMat);
        post.position.set(px, 0.585, pz);
        post.castShadow = true;
        group.add(post);

        // 贴肤 EMS 脉冲微光环（平时透明，贴肤导通时脉动发光）
        const haloMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide
        });
        const halo = new THREE.Mesh(new THREE.RingGeometry(0.152, 0.185, 28), haloMat);
        halo.rotation.x = -Math.PI / 2;
        halo.position.set(px, 0.625, pz);
        group.add(halo);
        refs.emsHaloMats.push(haloMat);
      });

      // 中心传感金针 + 宝石红底座套环
      const pinCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.072, 0.06, 20), lensMat);
      pinCollar.position.set(0, 0.615, 0);
      group.add(pinCollar);

      const pinShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.08, 18), goldMat);
      pinShaft.position.set(0, 0.64, 0);
      group.add(pinShaft);

      const pinTip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 18, 14), goldMat);
      pinTip.position.set(0, 0.68, 0);
      group.add(pinTip);

      attachOpticalGlow('255, 55, 50', 0xff3232, 0.61);

    } else if (headId === C.HEAD_3) {
      // ==================== 头 3：蓝光 415 + 15℃冰敷制冷 ====================
      // 16 面钻石切面双层银色金属外壳（还原参考图几何菱面光影）
      const facetedMat = new THREE.MeshStandardMaterial({
        color: 0xe0e6ef,
        metalness: 0.84,
        roughness: 0.24,
        flatShading: true
      });
      const lowerFacet = new THREE.Mesh(new THREE.CylinderGeometry(0.655, 0.56, 0.24, 16), facetedMat);
      lowerFacet.position.y = 0.16;
      lowerFacet.castShadow = true;
      group.add(lowerFacet);

      const upperFacet = new THREE.Mesh(new THREE.CylinderGeometry(0.645, 0.655, 0.30, 16), facetedMat);
      upperFacet.position.y = 0.43;
      upperFacet.castShadow = true;
      group.add(upperFacet);

      // 侧面菱形 5 点微孔散热阵列（精准还原 head3_blue_cooling.png 散热孔）
      const dotGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.02, 8);
      dotGeo.rotateX(Math.PI / 2);
      const diamondOffsets = [[0, 0], [0, 0.038], [0, -0.038], [0.038, 0], [-0.038, 0]];
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.PI / 16;
        const cluster = new THREE.Group();
        cluster.position.set(Math.cos(ang) * 0.642, 0.35, Math.sin(ang) * 0.642);
        cluster.rotation.y = -ang + Math.PI / 2;
        diamondOffsets.forEach(([ox, oy]) => {
          const d = new THREE.Mesh(dotGeo, ventMat);
          d.position.set(ox, oy, 0);
          cluster.add(d);
        });
        group.add(cluster);
      }

      // 顶部精致金属外包边
      const topRim = new THREE.Mesh(new THREE.TorusGeometry(0.618, 0.028, 14, 48), satinMetalMat);
      topRim.rotation.x = Math.PI / 2;
      topRim.position.y = 0.585;
      group.add(topRim);

      // 深邃蓝宝石色 415nm 光学透光环
      const blueLensMat = new THREE.MeshPhysicalMaterial({
        color: 0x1652d4,
        emissive: 0x062070,
        emissiveIntensity: 0.22,
        roughness: 0.08,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        transparent: true,
        opacity: 0.86
      });
      refs.faceMat = blueLensMat;
      const blueBase = new THREE.Mesh(new THREE.CylinderGeometry(0.59, 0.59, 0.04, 48), blueLensMat);
      blueBase.position.y = 0.578;
      group.add(blueBase);

      // 18 颗 415nm 蓝光 SMD 灯珠
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2;
        const smd = makeSmdLed(0x74c0fc, 0x1e78ff);
        smd.mesh.position.set(Math.cos(ang) * 0.415, 0.598, Math.sin(ang) * 0.415);
        smd.mesh.rotation.y = -ang;
        group.add(smd.mesh);
        refs.leds.push(smd.mat);
      }

      // 中心大面积倒角拉丝制冷铝板（制冷时泛出淡淡冰蓝冷霜光泽）
      const plateMat = new THREE.MeshStandardMaterial({
        color: 0xeef3fa,
        metalness: 0.82,
        roughness: 0.18,
        emissive: 0x000000,
        emissiveIntensity: 0
      });
      refs.coolPlateMat = plateMat;
      const platePts = [
        new THREE.Vector2(0.00, 0.00),
        new THREE.Vector2(0.285, 0.00),
        new THREE.Vector2(0.285, 0.042),
        new THREE.Vector2(0.268, 0.062),
        new THREE.Vector2(0.00, 0.064)
      ];
      const centerPlate = new THREE.Mesh(new THREE.LatheGeometry(platePts, 40), plateMat);
      centerPlate.position.y = 0.585;
      centerPlate.castShadow = true;
      group.add(centerPlate);

      // 外圈 3 段带圆润端帽的弧形金属导冷条
      const arcSpan = Math.PI * 0.44;
      const arcR = 0.495;
      const arcTube = 0.036;
      for (let k = 0; k < 3; k++) {
        const startAng = k * ((Math.PI * 2) / 3) + 0.28;
        const arc = new THREE.Mesh(new THREE.TorusGeometry(arcR, arcTube, 14, 24, arcSpan), plateMat);
        arc.rotation.x = Math.PI / 2;
        arc.rotation.z = startAng;
        arc.position.y = 0.618;
        group.add(arc);

        // 弧条两端球形圆角封头
        [startAng, startAng + arcSpan].forEach(a => {
          const cap = new THREE.Mesh(new THREE.SphereGeometry(arcTube, 14, 12), plateMat);
          cap.position.set(Math.cos(a) * arcR, 0.618, -Math.sin(a) * arcR);
          group.add(cap);
        });
      }

      attachOpticalGlow('40, 135, 255', 0x2684ff, 0.61);

    } else {
      // 未知 / 非法测试头
      const unkMat = new THREE.MeshStandardMaterial({ color: 0x3b4250, metalness: 0.5, roughness: 0.6 });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.54, 0.50, 28), unkMat);
      body.position.y = 0.27;
      group.add(body);
      const warnBand = new THREE.Mesh(new THREE.CylinderGeometry(0.60, 0.60, 0.10, 28), new THREE.MeshStandardMaterial({
        color: 0xf59e0b, emissive: 0x451a03, roughness: 0.4
      }));
      warnBand.position.y = 0.49;
      group.add(warnBand);
    }

    group.userData.refs = refs;
    return group;
  }

  class B01Scene3D {
    constructor(canvas, screenCanvas, callbacks) {
      this.canvas = canvas;
      this.screenCanvas = screenCanvas;
      this.cb = callbacks || {};

      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.15;

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x0b1019);
      this.scene.fog = new THREE.Fog(0x0b1019, 14, 30);

      this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 60);

      // 轻量内置轨道相机参数（不依赖外部 OrbitControls.js，100% 离线可用）
      this.camSpherical = { theta: 0.42, phi: 1.26, radius: 9.2 };
      this.camTarget = new THREE.Vector3(0, 1.55, 0);
      this.camGoal = { theta: 0.42, phi: 1.26, radius: 9.2, tx: 0, ty: 1.55, tz: 0 };

      this.raycaster = new THREE.Raycaster();
      this.mouse = new THREE.Vector2();
      this.clickables = [];
      this.xray = false;
      this.activeBtnMeshes = {};
      this.mountedHeadMesh = null;
      this.mountedHeadId = null;
      this.headAnimPhase = 'idle'; // 'idle' | 'detaching' | 'flying_out' | 'flying_in' | 'attaching'
      this.headAnimT = 1.0;        // 0..1 动画进度
      this.pendingHeadId = null;   // 当前动画结束后待装入的新头 ID
      this.flyingHead = null;      // 空中弧线飞行过渡中的护理头
      this.flyFromPos = new THREE.Vector3();
      this.flyToPos = new THREE.Vector3();
      this.flyFromQuat = new THREE.Quaternion();
      this.flyToQuat = new THREE.Quaternion();
      this.flyHeadId = C.HEAD_NONE;
      this.spareSpotPos = {};      // 各护理头桌面展台世界坐标

      this._setupLights();
      this._buildStudio();
      this._buildBase();
      this._buildHostDevice();
      this._buildSpareHeads();
      this._bindPointerEvents();
      this.resize();
    }

    _setupLights() {
      this.scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.85));

      const key = new THREE.DirectionalLight(0xffffff, 1.35);
      key.position.set(5.5, 9.0, 6.5);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.near = 1;
      key.shadow.camera.far = 25;
      key.shadow.camera.left = -6;
      key.shadow.camera.right = 6;
      key.shadow.camera.top = 6;
      key.shadow.camera.bottom = -4;
      this.scene.add(key);

      const rim = new THREE.DirectionalLight(0x93c5fd, 0.75);
      rim.position.set(-6.0, 5.0, -5.0);
      this.scene.add(rim);

      const fill = new THREE.PointLight(0xffe4e6, 0.45, 16);
      fill.position.set(-3.5, 2.5, 4.5);
      this.scene.add(fill);
    }

    _buildStudio() {
      const floor = new THREE.Mesh(
        new THREE.CylinderGeometry(5.6, 5.8, 0.16, 64),
        new THREE.MeshStandardMaterial({ color: 0x131b29, metalness: 0.25, roughness: 0.65 })
      );
      floor.position.y = -0.08;
      floor.receiveShadow = true;
      this.scene.add(floor);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(5.52, 5.60, 64),
        new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.005;
      this.scene.add(ring);
    }

    _buildBase() {
      // 立式充电底座（还原 host_and_base.jpg 圆拱金属底座 + 正面状态小蓝灯）
      this.baseGroup = new THREE.Group();
      const pts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(1.08, 0.0),
        new THREE.Vector2(1.04, 0.18),
        new THREE.Vector2(0.95, 0.48),
        new THREE.Vector2(0.76, 0.78),
        new THREE.Vector2(0.56, 0.90),
        new THREE.Vector2(0.46, 0.90),
        new THREE.Vector2(0.44, 0.35),
        new THREE.Vector2(0.0, 0.35)
      ];
      const baseMat = new THREE.MeshStandardMaterial({
        color: 0xd5dce6,
        metalness: 0.88,
        roughness: 0.20
      });
      const baseMesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 48), baseMat);
      baseMesh.castShadow = true;
      baseMesh.receiveShadow = true;
      baseMesh.userData = { clickType: 'toggle_dock' };
      this.baseGroup.add(baseMesh);
      this.clickables.push(baseMesh);

      // 底座正面指示灯（充电蓝灯 / 充满绿灯）
      this.baseLedMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        emissive: 0x000000,
        emissiveIntensity: 0
      });
      const baseLed = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 16), this.baseLedMat);
      baseLed.position.set(0, 0.72, 0.77);
      this.baseGroup.add(baseLed);

      this.scene.add(this.baseGroup);
    }

    _buildHostDevice() {
      // B01 手持主机（哑光金属机身 + 略微前倾顶部颈口 + 隐藏式 LED 屏 + S1/S2 双键）
      this.hostGroup = new THREE.Group();
      this.hostGroup.position.set(0, 0.75, 0);

      // 外壳材质（支持 X-Ray 透视切换）
      this.shellMat = new THREE.MeshStandardMaterial({
        color: 0xdce2ec,
        metalness: 0.86,
        roughness: 0.22,
        transparent: true,
        opacity: 1.0
      });

      // 一体成型流线金属主机机身（单网格放样，从手柄无缝弯折至倾斜接口，零接缝零锯齿）
      const unibody = buildUnibodyHandleGeometry();
      const handleMesh = new THREE.Mesh(unibody.geometry, this.shellMat);
      handleMesh.castShadow = true;
      handleMesh.receiveShadow = true;
      this.hostGroup.add(handleMesh);

      // 内部透视组件（2S 7.4V 锂电池组 + CMS79F726 主控板，X-Ray 模式下清晰可见）
      this.internalsGroup = new THREE.Group();
      const cellMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, metalness: 0.35, roughness: 0.4 });
      const cell1 = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.35, 20), cellMat);
      cell1.position.set(-0.17, 1.05, -0.05);
      const cell2 = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.35, 20), cellMat);
      cell2.position.set(0.17, 1.05, -0.05);
      const pcb = new THREE.Mesh(
        new THREE.BoxGeometry(0.52, 1.45, 0.05),
        new THREE.MeshStandardMaterial({ color: 0x0f5132, roughness: 0.5 })
      );
      pcb.position.set(0, 1.85, 0.22);
      const mcu = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.26, 0.06),
        new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3 })
      );
      mcu.position.set(0, 1.95, 0.26);
      this.internalsGroup.add(cell1, cell2, pcb, mcu);
      this.internalsGroup.visible = false;
      this.hostGroup.add(this.internalsGroup);

      // 内嵌式弧形隐藏 LED 屏 + 外层弧形熏黑亚克力高光罩（完全贴合机身锥面弧度，无凸起方框）
      this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
      this.screenTex.minFilter = THREE.LinearFilter;
      this.screenTex.magFilter = THREE.LinearFilter;
      this.screenTex.anisotropy = 4;

      const scrY = 2.00;
      const scrH = 0.68;
      // 机身在 y=1.66..2.34 处的精确半径：rBot≈0.478, rTop≈0.511
      const rBotBase = 0.478;
      const rTopBase = 0.511;

      // 1. 内嵌暗黑视窗底衬（紧贴金属机身弧面）
      const recessTheta = 0.92;
      const screenBack = new THREE.Mesh(
        new THREE.CylinderGeometry(rTopBase + 0.0025, rBotBase + 0.0025, scrH, 32, 1, true, -recessTheta / 2, recessTheta),
        new THREE.MeshStandardMaterial({ color: 0x05070b, roughness: 0.35, metalness: 0.1 })
      );
      screenBack.position.y = scrY;
      this.hostGroup.add(screenBack);

      // 2. 内嵌 LED 发光显示层（贴合弧面映射到实时 led_screen.js 显存）
      const dispTheta = 0.84;
      const screenDisplay = new THREE.Mesh(
        new THREE.CylinderGeometry(rTopBase + 0.0045, rBotBase + 0.0045, scrH - 0.05, 32, 1, true, -dispTheta / 2, dispTheta),
        new THREE.MeshBasicMaterial({ map: this.screenTex })
      );
      screenDisplay.position.y = scrY;
      this.hostGroup.add(screenDisplay);

      // 3. 最外层弧形熏黑透明亚克力保护罩（带清漆高光反射，完美罩住内部 LED 屏）
      const lensTheta = 0.95;
      const acrylicLens = new THREE.Mesh(
        new THREE.CylinderGeometry(rTopBase + 0.0095, rBotBase + 0.0095, scrH + 0.02, 36, 1, true, -lensTheta / 2, lensTheta),
        new THREE.MeshPhysicalMaterial({
          color: 0x0b1220,
          roughness: 0.05,
          metalness: 0.12,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          transparent: true,
          opacity: 0.34,
          depthWrite: false
        })
      );
      acrylicLens.position.y = scrY;
      this.hostGroup.add(acrylicLens);

      // 2 个可点击物理按键（S1 开关机/启停键 + S2 档位键）
      const btnGeo = new THREE.CylinderGeometry(0.115, 0.12, 0.05, 28);
      const s1Mat = new THREE.MeshStandardMaterial({ map: makeButtonTexture(true), roughness: 0.3, metalness: 0.25 });
      const s2Mat = new THREE.MeshStandardMaterial({ map: makeButtonTexture(false), roughness: 0.3, metalness: 0.25 });

      const btnS1 = new THREE.Mesh(btnGeo, s1Mat);
      btnS1.rotation.x = Math.PI / 2 - 0.04;
      btnS1.position.set(0, 1.44, 0.475);
      btnS1.userData = { clickType: 'key', keyName: 's1', restZ: 0.475 };
      this.hostGroup.add(btnS1);
      this.clickables.push(btnS1);
      this.activeBtnMeshes.s1 = btnS1;

      const btnS2 = new THREE.Mesh(btnGeo, s2Mat);
      btnS2.rotation.x = Math.PI / 2 - 0.03;
      btnS2.position.set(0, 1.12, 0.462);
      btnS2.userData = { clickType: 'key', keyName: 's2', restZ: 0.462 };
      this.hostGroup.add(btnS2);
      this.clickables.push(btnS2);
      this.activeBtnMeshes.s2 = btnS2;

      // 顶部护理头接口端面（严丝合缝贴合一体机身顶面）
      this.headMountPivot = new THREE.Group();
      this.headMountPivot.position.set(0, unibody.endY, unibody.endZ);
      this.headMountPivot.rotation.x = unibody.endAngle;

      // 凹陷卡扣接口槽 + 3 处旋转锁止卡槽 + 4 颗金色 CON1 弹簧触针
      const socketOuter = new THREE.Mesh(
        new THREE.CylinderGeometry(0.46, 0.46, 0.015, 40),
        new THREE.MeshStandardMaterial({ color: 0x1e2532, metalness: 0.45, roughness: 0.45 })
      );
      socketOuter.position.y = 0.006;
      this.headMountPivot.add(socketOuter);

      const socketInner = new THREE.Mesh(
        new THREE.CylinderGeometry(0.31, 0.31, 0.02, 36),
        new THREE.MeshStandardMaterial({ color: 0x0f141d, metalness: 0.25, roughness: 0.65 })
      );
      socketInner.position.y = 0.010;
      this.headMountPivot.add(socketInner);

      const notchMat = new THREE.MeshStandardMaterial({ color: 0x0b0f16, roughness: 0.7 });
      for (let k = 0; k < 3; k++) {
        const ang = (k / 3) * Math.PI * 2;
        const notch = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.05), notchMat);
        notch.position.set(Math.cos(ang) * 0.38, 0.010, Math.sin(ang) * 0.38);
        notch.rotation.y = -ang + Math.PI / 2;
        this.headMountPivot.add(notch);
      }

      const pinMat = new THREE.MeshStandardMaterial({ color: 0xf5c84c, metalness: 0.92, roughness: 0.18 });
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.034, 0.065, 16), pinMat);
        p.position.set(Math.cos(ang) * 0.145, 0.040, Math.sin(ang) * 0.145);
        this.headMountPivot.add(p);
      }

      // 护理头挂槽（紧贴一体机身顶面，带平滑装卸动画）
      this.headSlot = new THREE.Group();
      this.headSlot.position.y = 0.012;
      this.headMountPivot.add(this.headSlot);
      this.hostGroup.add(this.headMountPivot);

      this.dockAnim = 0.0; // 0=手持离座, 1=完全插进底座
      this.scene.add(this.hostGroup);
    }

    _buildSpareHeads() {
      // 桌面上摆放 3 个可点击的备用护理头展位（已装在主机上的那个自动隐藏，点桌面备头即可一键换头！）
      this.spareHeads = {};
      const spots = [
        { id: C.HEAD_1, x: -2.15, z: 0.85 },
        { id: C.HEAD_2, x: 2.15,  z: 0.85 },
        { id: C.HEAD_3, x: 2.35,  z: -0.75 }
      ];
      spots.forEach(s => {
        const holder = new THREE.Group();
        holder.position.set(s.x, 0.02, s.z);

        // 小展台托盘
        const pad = new THREE.Mesh(
          new THREE.CylinderGeometry(0.76, 0.80, 0.05, 32),
          new THREE.MeshStandardMaterial({ color: 0x182235, metalness: 0.3, roughness: 0.6 })
        );
        pad.receiveShadow = true;
        holder.add(pad);

        const headMesh = buildHeadMesh(s.id);
        headMesh.position.y = 0.03;
        headMesh.traverse(obj => {
          if (obj.isMesh) obj.userData = { clickType: 'swap_head', headId: s.id };
        });
        holder.add(headMesh);
        this.clickables.push(headMesh);
        this.scene.add(holder);
        this.spareHeads[s.id] = headMesh;
        this.spareSpotPos[s.id] = new THREE.Vector3(s.x, 0.05, s.z);
      });
    }

    setCameraPreset(name) {
      const presets = {
        overview:    { theta: 0.42,  phi: 1.24, radius: 9.2, tx: 0,    ty: 1.85, tz: 0 },
        screen:      { theta: 0.05,  phi: 1.48, radius: 4.1, tx: 0,    ty: 2.45, tz: 0.2 },
        head_face:   { theta: 0.15,  phi: 1.02, radius: 4.2, tx: 0,    ty: 3.95, tz: 0.5 },
        base_spares: { theta: 0.55,  phi: 1.08, radius: 7.4, tx: 0.3,  ty: 0.85, tz: 0.2 }
      };
      const p = presets[name] || presets.overview;
      Object.assign(this.camGoal, p);
    }

    setXray(en) {
      this.xray = !!en;
      this.shellMat.opacity = this.xray ? 0.28 : 1.0;
      this.shellMat.depthWrite = !this.xray;
      this.internalsGroup.visible = this.xray;
    }

    setButtonVisualPressed(keyName, pressed) {
      const m = this.activeBtnMeshes[keyName];
      if (!m) return;
      m.position.z = m.userData.restZ - (pressed ? 0.025 : 0);
    }

    _bindPointerEvents() {
      let dragging = false;
      let dragButton = 0;
      let lastX = 0, lastY = 0;
      let activeKeyDown = null;

      const getHit = (clientX, clientY) => {
        const rect = this.canvas.getBoundingClientRect();
        this.mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        this.mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.mouse, this.camera);
        const hits = this.raycaster.intersectObjects(this.clickables, true);
        return hits.length > 0 ? hits[0].object : null;
      };

      this.canvas.addEventListener('contextmenu', e => e.preventDefault());

      this.canvas.addEventListener('pointerdown', e => {
        const hit = getHit(e.clientX, e.clientY);
        if (e.button === 0 && hit && hit.userData) {
          if (hit.userData.clickType === 'key') {
            activeKeyDown = hit.userData.keyName;
            this.setButtonVisualPressed(activeKeyDown, true);
            if (this.cb.onKeyDown) this.cb.onKeyDown(activeKeyDown);
            return;
          }
          if (hit.userData.clickType === 'swap_head') {
            if (this.cb.onSwapHead) this.cb.onSwapHead(hit.userData.headId);
            return;
          }
          if (hit.userData.clickType === 'detach_head') {
            if (this.cb.onDetachHead) this.cb.onDetachHead();
            return;
          }
          if (hit.userData.clickType === 'toggle_dock') {
            if (this.cb.onToggleDock) this.cb.onToggleDock();
            return;
          }
        }
        dragging = true;
        dragButton = e.button;
        lastX = e.clientX;
        lastY = e.clientY;
      });

      window.addEventListener('pointermove', e => {
        if (!dragging) {
          const hit = getHit(e.clientX, e.clientY);
          this.canvas.style.cursor = (hit && hit.userData && hit.userData.clickType) ? 'pointer' : 'grab';
          return;
        }
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        if (dragButton === 0) {
          this.camGoal.theta -= dx * 0.008;
          this.camGoal.phi = Math.max(0.25, Math.min(Math.PI * 0.49, this.camGoal.phi - dy * 0.007));
        } else {
          this.camGoal.tx -= dx * 0.008;
          this.camGoal.ty += dy * 0.008;
        }
      });

      window.addEventListener('pointerup', () => {
        if (activeKeyDown) {
          this.setButtonVisualPressed(activeKeyDown, false);
          if (this.cb.onKeyUp) this.cb.onKeyUp(activeKeyDown);
          activeKeyDown = null;
        }
        dragging = false;
      });

      this.canvas.addEventListener('wheel', e => {
        e.preventDefault();
        this.camGoal.radius = Math.max(3.2, Math.min(16, this.camGoal.radius * (1 + e.deltaY * 0.001)));
      }, { passive: false });

      // 手机端双指捏合缩放 + 双指平移手势支持
      let pinchDist = 0;
      let pinchMid = null;
      this.canvas.addEventListener('touchstart', e => {
        if (e.touches.length === 2) {
          dragging = false;
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          pinchDist = Math.hypot(dx, dy);
          pinchMid = {
            x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
            y: (e.touches[0].clientY + e.touches[1].clientY) / 2
          };
        }
      }, { passive: true });

      this.canvas.addEventListener('touchmove', e => {
        if (e.touches.length === 2) {
          e.preventDefault();
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          const dist = Math.hypot(dx, dy);
          if (pinchDist > 0 && dist > 0) {
            const scale = pinchDist / dist;
            this.camGoal.radius = Math.max(3.2, Math.min(16, this.camGoal.radius * scale));
          }
          pinchDist = dist;
          const mid = {
            x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
            y: (e.touches[0].clientY + e.touches[1].clientY) / 2
          };
          if (pinchMid) {
            this.camGoal.tx -= (mid.x - pinchMid.x) * 0.008;
            this.camGoal.ty += (mid.y - pinchMid.y) * 0.008;
          }
          pinchMid = mid;
        }
      }, { passive: false });

      this.canvas.addEventListener('touchend', e => {
        if (e.touches.length < 2) {
          pinchDist = 0;
          pinchMid = null;
        }
      }, { passive: true });
    }

    resize() {
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / Math.max(1, h);
      this.camera.updateProjectionMatrix();
    }

    _clearFlyingHead() {
      if (this.flyingHead) {
        this.scene.remove(this.flyingHead);
        this.flyingHead = null;
      }
      this.flyHeadId = C.HEAD_NONE;
    }

    _refreshSpareVisibility() {
      [C.HEAD_1, C.HEAD_2, C.HEAD_3].forEach(id => {
        if (this.spareHeads[id]) {
          this.spareHeads[id].visible = (this.mountedHeadId !== id && this.flyHeadId !== id);
        }
      });
    }

    _mountHeadNow(headId) {
      if (this.mountedHeadMesh) {
        this.headSlot.remove(this.mountedHeadMesh);
        const idx = this.clickables.indexOf(this.mountedHeadMesh);
        if (idx >= 0) this.clickables.splice(idx, 1);
        this.mountedHeadMesh = null;
      }
      this.mountedHeadId = headId;
      if (headId !== C.HEAD_NONE) {
        this.mountedHeadMesh = buildHeadMesh(headId);
        this.mountedHeadMesh.traverse(obj => {
          if (obj.isMesh) obj.userData = { clickType: 'detach_head' };
        });
        this.headSlot.add(this.mountedHeadMesh);
        this.clickables.push(this.mountedHeadMesh);
      }
      this._refreshSpareVisibility();
    }

    // 计算主机接口正上方悬停对准点的世界坐标与四元数（含解锁预旋角）
    _getSlotHoverPose(twistAng) {
      this.hostGroup.updateMatrixWorld(true);
      const localPos = new THREE.Vector3(0, 0.72, 0);
      const worldPos = this.headSlot.localToWorld(localPos.clone());
      const slotQuat = new THREE.Quaternion();
      this.headSlot.getWorldQuaternion(slotQuat);
      const twistQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), twistAng);
      slotQuat.multiply(twistQ);
      return { pos: worldPos, quat: slotQuat };
    }

    _startFlyIn(nextId, twistAng) {
      this._clearFlyingHead();
      if (nextId === C.HEAD_NONE) {
        this.headAnimPhase = 'idle';
        this.headAnimT = 1.0;
        this._refreshSpareVisibility();
        return;
      }
      const spot = this.spareSpotPos[nextId];
      if (!spot) {
        // 未知头无桌面展台，直接走上方滑入旋转锁紧
        this._mountHeadNow(nextId);
        this.headAnimPhase = 'attaching';
        this.headAnimT = 0.0;
        return;
      }
      this.flyHeadId = nextId;
      this.flyingHead = buildHeadMesh(nextId);
      this.flyFromPos.copy(spot);
      this.flyFromQuat.identity();
      const hover = this._getSlotHoverPose(twistAng);
      this.flyToPos.copy(hover.pos);
      this.flyToQuat.copy(hover.quat);
      this.flyingHead.position.copy(this.flyFromPos);
      this.flyingHead.quaternion.copy(this.flyFromQuat);
      this.scene.add(this.flyingHead);
      this.headAnimPhase = 'flying_in';
      this.headAnimT = 0.0;
      this._refreshSpareVisibility();
    }

    _syncMountedHead(phy, dtSec) {
      const wantId = phy.mountedHead;
      const ease = t => t * t * (3 - 2 * t);
      const twistAng = -0.68; // 约 -39° 旋转卡扣解锁角

      if (this.mountedHeadId === null) {
        this._mountHeadNow(wantId);
        this.headAnimPhase = 'idle';
        this.headAnimT = 1.0;
      } else if (this.headAnimPhase === 'idle' && wantId !== this.mountedHeadId) {
        if (this.mountedHeadId !== C.HEAD_NONE && this.mountedHeadMesh) {
          this.pendingHeadId = wantId;
          this.headAnimPhase = 'detaching';
          this.headAnimT = 0.0;
        } else {
          this.pendingHeadId = null;
          this._startFlyIn(wantId, twistAng);
        }
      } else if (this.headAnimPhase !== 'idle' && wantId !== this.pendingHeadId && wantId !== this.flyHeadId && wantId !== this.mountedHeadId) {
        // 动画中途用户又点了其他头：记下最新目标，当前段结束后衔接
        this.pendingHeadId = wantId;
      }

      if (this.headAnimPhase === 'detaching') {
        // 第1段：在主机接口逆时针旋转解锁 + 沿轴向缓缓拔出（约 0.85s）
        this.headAnimT = Math.min(1.0, this.headAnimT + Math.min(0.1, dtSec * 1.15));
        if (this.mountedHeadMesh) {
          if (this.headAnimT <= 0.48) {
            const u = ease(this.headAnimT / 0.48);
            this.mountedHeadMesh.position.y = 0.0;
            this.mountedHeadMesh.rotation.y = twistAng * u;
          } else {
            const u = ease((this.headAnimT - 0.48) / 0.52);
            this.mountedHeadMesh.position.y = u * 0.72;
            this.mountedHeadMesh.rotation.y = twistAng;
          }
        }
        if (this.headAnimT >= 1.0) {
          const oldId = this.mountedHeadId;
          const spot = this.spareSpotPos[oldId];
          if (spot && this.mountedHeadMesh) {
            // 无缝读取当前世界坐标与姿态，转入空中弧线飞回桌面展台
            this.hostGroup.updateMatrixWorld(true);
            this.mountedHeadMesh.getWorldPosition(this.flyFromPos);
            this.mountedHeadMesh.getWorldQuaternion(this.flyFromQuat);
            this._mountHeadNow(C.HEAD_NONE);

            this._clearFlyingHead();
            this.flyHeadId = oldId;
            this.flyingHead = buildHeadMesh(oldId);
            this.flyToPos.copy(spot);
            this.flyToQuat.identity();
            this.flyingHead.position.copy(this.flyFromPos);
            this.flyingHead.quaternion.copy(this.flyFromQuat);
            this.scene.add(this.flyingHead);
            this.headAnimPhase = 'flying_out';
            this.headAnimT = 0.0;
            this._refreshSpareVisibility();
          } else {
            this._mountHeadNow(C.HEAD_NONE);
            const nextId = (this.pendingHeadId !== null) ? this.pendingHeadId : wantId;
            this.pendingHeadId = null;
            this._startFlyIn(nextId, twistAng);
          }
        }
      } else if (this.headAnimPhase === 'flying_out') {
        // 第2段：从主机上方沿抛物线缓缓飞回桌面展台并平滑回正直立（约 1.1s，零瞬移）
        this.headAnimT = Math.min(1.0, this.headAnimT + Math.min(0.08, dtSec * 0.90));
        if (this.flyingHead) {
          const u = ease(this.headAnimT);
          this.flyingHead.position.lerpVectors(this.flyFromPos, this.flyToPos, u);
          this.flyingHead.position.y += Math.sin(u * Math.PI) * 0.65;
          this.flyingHead.quaternion.copy(this.flyFromQuat).slerp(this.flyToQuat, u);
        }
        if (this.headAnimT >= 1.0) {
          this._clearFlyingHead();
          this._refreshSpareVisibility();
          const nextId = (this.pendingHeadId !== null) ? this.pendingHeadId : wantId;
          this.pendingHeadId = null;
          this._startFlyIn(nextId, twistAng);
        }
      } else if (this.headAnimPhase === 'flying_in') {
        // 装头第1段：从桌面展台优雅升起，沿弧线飞向主机接口上方并自动对准前倾角（约 1.05s）
        this.headAnimT = Math.min(1.0, this.headAnimT + Math.min(0.08, dtSec * 0.95));
        if (this.flyingHead) {
          const hover = this._getSlotHoverPose(twistAng);
          this.flyToPos.copy(hover.pos);
          this.flyToQuat.copy(hover.quat);
          const u = ease(this.headAnimT);
          this.flyingHead.position.lerpVectors(this.flyFromPos, this.flyToPos, u);
          this.flyingHead.position.y += Math.sin(u * Math.PI) * 0.65;
          this.flyingHead.quaternion.copy(this.flyFromQuat).slerp(this.flyToQuat, u);
        }
        if (this.headAnimT >= 1.0) {
          const idToMount = this.flyHeadId;
          this._clearFlyingHead();
          this._mountHeadNow(idToMount);
          if (this.mountedHeadMesh) {
            this.mountedHeadMesh.position.y = 0.72;
            this.mountedHeadMesh.rotation.y = twistAng;
          }
          this.headAnimPhase = 'attaching';
          this.headAnimT = 0.0;
        }
      } else if (this.headAnimPhase === 'attaching') {
        // 装头第2段：沿接口轴向缓缓滑入贴合 + 顺时针旋转 39° 锁紧（约 0.85s）
        this.headAnimT = Math.min(1.0, this.headAnimT + Math.min(0.1, dtSec * 1.15));
        if (this.mountedHeadMesh) {
          if (this.headAnimT <= 0.50) {
            const u = ease(this.headAnimT / 0.50);
            this.mountedHeadMesh.position.y = (1.0 - u) * 0.72;
            this.mountedHeadMesh.rotation.y = twistAng;
          } else {
            const u = ease((this.headAnimT - 0.50) / 0.50);
            this.mountedHeadMesh.position.y = phy.headLocked ? 0.0 : 0.06;
            const targetRot = phy.headLocked ? 0.0 : twistAng * 0.55;
            this.mountedHeadMesh.rotation.y = twistAng * (1.0 - u) + targetRot * u;
          }
        }
        if (this.headAnimT >= 1.0) {
          this.headAnimPhase = 'idle';
        }
      } else if (this.mountedHeadMesh) {
        // 静止态：锁紧贴合 vs 松动半旋提示
        const tgtY = phy.headLocked ? 0.0 : 0.06;
        const tgtRot = phy.headLocked ? 0.0 : twistAng * 0.55;
        this.mountedHeadMesh.position.y += (tgtY - this.mountedHeadMesh.position.y) * Math.min(1, dtSec * 8);
        this.mountedHeadMesh.rotation.y += (tgtRot - this.mountedHeadMesh.rotation.y) * Math.min(1, dtSec * 8);
      }
    }

    render(fw, dtSec) {
      // 平滑插值相机
      const k = Math.min(1, dtSec * 8);
      this.camSpherical.theta += (this.camGoal.theta - this.camSpherical.theta) * k;
      this.camSpherical.phi += (this.camGoal.phi - this.camSpherical.phi) * k;
      this.camSpherical.radius += (this.camGoal.radius - this.camSpherical.radius) * k;
      this.camTarget.x += (this.camGoal.tx - this.camTarget.x) * k;
      this.camTarget.y += (this.camGoal.ty - this.camTarget.y) * k;
      this.camTarget.z += (this.camGoal.tz - this.camTarget.z) * k;

      const { theta, phi, radius } = this.camSpherical;
      this.camera.position.set(
        this.camTarget.x + radius * Math.sin(phi) * Math.sin(theta),
        this.camTarget.y + radius * Math.cos(phi),
        this.camTarget.z + radius * Math.sin(phi) * Math.cos(theta)
      );
      this.camera.lookAt(this.camTarget);

      // 两段式平滑插拔底座动画：
      // 离座(0) = 抬起微倾悬浮手持态 (y=1.35, z=0.55, rotX=-0.08)
      // 过顶(0.45) = 移至底座正上方对齐插槽 (y=1.35, z=0, rotX=0)
      // 插稳(1.0) = 垂直顺滑插入底座槽底 (y=0.35, z=0, rotX=0)
      const dockGoal = fw.phy.dockedBase ? 1.0 : 0.0;
      const stepAmt = Math.min(1, dtSec * 3.2);
      if (this.dockAnim < dockGoal) this.dockAnim = Math.min(dockGoal, this.dockAnim + stepAmt);
      else if (this.dockAnim > dockGoal) this.dockAnim = Math.max(dockGoal, this.dockAnim - stepAmt);

      const ease = t => t * t * (3 - 2 * t);
      let baseX = 0, baseY = 1.35, baseZ = 0.55, rotX = -0.08;
      if (this.dockAnim <= 0.45) {
        const u = ease(this.dockAnim / 0.45);
        baseY = 1.35 + Math.sin(u * Math.PI) * 0.14;
        baseZ = 0.55 * (1 - u);
        rotX = -0.08 * (1 - u);
      } else {
        const u = ease((this.dockAnim - 0.45) / 0.55);
        baseY = 1.35 * (1 - u) + 0.35 * u;
        baseZ = 0;
        rotX = 0;
      }

      this.hostGroup.rotation.x = rotX;
      if (fw.host.vibeRemMs > 0) {
        this.hostGroup.position.set(
          baseX + (Math.random() - 0.5) * 0.035,
          baseY,
          baseZ + (Math.random() - 0.5) * 0.035
        );
      } else {
        this.hostGroup.position.set(baseX, baseY, baseZ);
      }

      // 底座正面指示灯（插到底座充电亮呼吸蓝灯，充满常亮绿灯）
      if (fw.phy.dockedBase && fw.host.state === C.ST_CHARGING) {
        if (fw.host.chgFull) {
          this.baseLedMat.color.setHex(0x4ade80);
          this.baseLedMat.emissive.setHex(0x22c55e);
          this.baseLedMat.emissiveIntensity = 1.6;
        } else {
          const pulse = 0.6 + 0.6 * Math.sin(performance.now() * 0.004);
          this.baseLedMat.color.setHex(0x38bdf8);
          this.baseLedMat.emissive.setHex(0x0ea5e9);
          this.baseLedMat.emissiveIntensity = pulse;
        }
      } else {
        this.baseLedMat.color.setHex(0x1e293b);
        this.baseLedMat.emissive.setHex(0x000000);
        this.baseLedMat.emissiveIntensity = 0;
      }

      // 同步护理头旋转装卸动画与光效 / EMS 电脉冲视效
      this._syncMountedHead(fw.phy, dtSec);
      if (this.mountedHeadMesh && this.mountedHeadMesh.userData.refs) {
        const refs = this.mountedHeadMesh.userData.refs;
        const hf = fw.headFw;
        const isWorking = fw.host.state === C.ST_WORKING && hf.active;
        const ledNorm = isWorking ? (hf.pwmLedRb / 1000) : 0;

        refs.leds.forEach(m => {
          m.emissiveIntensity = isWorking ? (1.2 + ledNorm * 3.8) : 0.05;
        });
        if (refs.glowLight) {
          refs.glowLight.intensity = isWorking ? (1.6 + ledNorm * 3.6) : 0;
        }
        if (refs.haloMat) {
          refs.haloMat.opacity = isWorking ? (0.35 + ledNorm * 0.65) : 0;
        }
        if (refs.beamMat) {
          refs.beamMat.opacity = isWorking ? (0.28 + ledNorm * 0.62) : 0;
        }
        if (refs.faceMat) {
          refs.faceMat.emissiveIntensity = isWorking ? (0.55 + ledNorm * 1.45) : 0.12;
        }
        if (refs.emsGlowMat) {
          // 头2 EMS 贴肤脉冲期间电极柱与底座光环泛起淡青电脉冲微光
          const burst = isWorking && fw.phy.emsBurstActive;
          if (burst) {
            const amp = 0.45 + (fw.phy.emsOutMa / 2.5) * 1.1;
            refs.emsGlowMat.emissive.setHex(0x38bdf8);
            refs.emsGlowMat.emissiveIntensity = amp * 0.7;
            if (refs.emsHaloMats) {
              refs.emsHaloMats.forEach(hm => { hm.opacity = Math.min(0.9, 0.35 + (fw.phy.emsOutMa / 2.5) * 0.55); });
            }
          } else {
            refs.emsGlowMat.emissive.setHex(0x000000);
            refs.emsGlowMat.emissiveIntensity = 0;
            if (refs.emsHaloMats) {
              refs.emsHaloMats.forEach(hm => { hm.opacity = 0; });
            }
          }
        }
        if (refs.coolPlateMat) {
          // 头3 制冷板随温度低于 22℃ 呈现细腻冰蓝冷霜微光
          const chill = Math.max(0, Math.min(1, (22 - fw.phy.headTempC) / 8));
          refs.coolPlateMat.emissive.setHex(0x38bdf8);
          refs.coolPlateMat.emissiveIntensity = chill * 0.38;
        }
      }

      this.screenTex.needsUpdate = true;
      this.renderer.render(this.scene, this.camera);
    }
  }

  global.B01_SIM = global.B01_SIM || {};
  global.B01_SIM.Scene3D = B01Scene3D;
})(window);
