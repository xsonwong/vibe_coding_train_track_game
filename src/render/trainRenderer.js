/**
 * Renders 6 country-specific multi-car trains smoothly following the continuous rail spline.
 */

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawCoupler(ctx, p1, p2) {
  ctx.save();
  ctx.strokeStyle = '#3c434d';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();
  ctx.restore();
}

function drawCarShadow(ctx, w, h) {
  ctx.fillStyle = 'rgba(28, 35, 45, 0.22)';
  roundRectPath(ctx, -w / 2 + 2, -h / 2 + 4, w, h, h * 0.35);
  ctx.fill();
}

function drawCoachWindows(ctx, len, wid, count, color = '#bde8ff') {
  const winW = (len * 0.68) / count - 3;
  const startX = -len * 0.34;
  ctx.fillStyle = color;
  for (let i = 0; i < count; i += 1) {
    const wx = startX + i * ((len * 0.68) / count);
    roundRectPath(ctx, wx, -wid * 0.28, winW, wid * 0.56, 2.5);
    ctx.fill();
  }
}

function drawShinkansen(ctx, role, len, wid, palette) {
  drawCarShadow(ctx, len, wid);
  if (role === 'head') {
    // Sleek bullet profile facing +X
    ctx.fillStyle = palette.trainPrimary;
    ctx.beginPath();
    ctx.moveTo(-len * 0.48, -wid * 0.48);
    ctx.lineTo(len * 0.14, -wid * 0.48);
    ctx.quadraticCurveTo(len * 0.58, -wid * 0.36, len * 0.58, 0);
    ctx.quadraticCurveTo(len * 0.58, wid * 0.36, len * 0.14, wid * 0.48);
    ctx.lineTo(-len * 0.48, wid * 0.48);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#c8d6e5';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Cobalt blue N700S stripe
    ctx.fillStyle = palette.trainSecondary;
    ctx.fillRect(-len * 0.46, -wid * 0.48, len * 0.66, wid * 0.14);
    ctx.fillRect(-len * 0.46, wid * 0.34, len * 0.66, wid * 0.14);

    // Visor cockpit
    ctx.fillStyle = '#1f2d3d';
    ctx.beginPath();
    ctx.ellipse(len * 0.24, 0, len * 0.12, wid * 0.26, 0, -Math.PI / 2, Math.PI / 2);
    ctx.fill();

    // Warm dual headlights
    ctx.fillStyle = '#fff5b8';
    ctx.beginPath();
    ctx.arc(len * 0.45, -wid * 0.18, 2.3, 0, Math.PI * 2);
    ctx.arc(len * 0.45, wid * 0.18, 2.3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = palette.trainPrimary;
    roundRectPath(ctx, -len * 0.48, -wid * 0.46, len * 0.96, wid * 0.92, 6);
    ctx.fill();
    ctx.strokeStyle = '#c8d6e5';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = palette.trainSecondary;
    ctx.fillRect(-len * 0.46, -wid * 0.46, len * 0.92, wid * 0.14);
    ctx.fillRect(-len * 0.46, wid * 0.32, len * 0.92, wid * 0.14);
    drawCoachWindows(ctx, len, wid * 0.72, 3, '#bfe8ff');
  }
}

function drawSteamTrain(ctx, role, len, wid, palette, distancePx) {
  drawCarShadow(ctx, len, wid);
  if (role === 'head') {
    // Crimson front buffer beam
    ctx.fillStyle = palette.trainSecondary;
    roundRectPath(ctx, len * 0.32, -wid * 0.5, len * 0.18, wid, 3);
    ctx.fill();

    // Emerald boiler
    ctx.fillStyle = palette.trainPrimary;
    roundRectPath(ctx, -len * 0.18, -wid * 0.4, len * 0.6, wid * 0.8, 6);
    ctx.fill();

    // Brass boiler bands & golden dome
    ctx.fillStyle = palette.trainAccent;
    ctx.fillRect(len * 0.04, -wid * 0.4, 3, wid * 0.8);
    ctx.fillRect(len * 0.22, -wid * 0.4, 3, wid * 0.8);
    ctx.beginPath();
    ctx.arc(len * 0.02, 0, wid * 0.22, 0, Math.PI * 2);
    ctx.fill();

    // Smokestack chimney with brass rim
    ctx.fillStyle = '#262b30';
    ctx.beginPath();
    ctx.arc(len * 0.3, 0, wid * 0.23, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = palette.trainAccent;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Cab roof
    ctx.fillStyle = palette.trainSecondary;
    roundRectPath(ctx, -len * 0.48, -wid * 0.46, len * 0.34, wid * 0.92, 4);
    ctx.fill();
    ctx.fillStyle = '#332e2c';
    roundRectPath(ctx, -len * 0.42, -wid * 0.35, len * 0.2, wid * 0.7, 3);
    ctx.fill();

    // Animated side rod indicator
    const rodOffset = Math.sin(distancePx * 0.22) * 3;
    ctx.fillStyle = '#dce2e8';
    ctx.fillRect(-len * 0.1 + rodOffset, -wid * 0.52, len * 0.38, 2.2);
    ctx.fillRect(-len * 0.1 + rodOffset, wid * 0.52 - 2.2, len * 0.38, 2.2);
  } else if (role === 'car1') {
    // Coal tender
    ctx.fillStyle = palette.trainPrimary;
    roundRectPath(ctx, -len * 0.45, -wid * 0.44, len * 0.9, wid * 0.88, 4);
    ctx.fill();
    ctx.strokeStyle = palette.trainAccent;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#2e3035';
    roundRectPath(ctx, -len * 0.32, -wid * 0.28, len * 0.64, wid * 0.56, 5);
    ctx.fill();
  } else {
    // Classic cream & crimson royal coach
    ctx.fillStyle = '#f8efd6';
    roundRectPath(ctx, -len * 0.48, -wid * 0.45, len * 0.96, wid * 0.9, 5);
    ctx.fill();
    ctx.fillStyle = palette.trainSecondary;
    ctx.fillRect(-len * 0.46, -wid * 0.45, len * 0.92, wid * 0.18);
    ctx.fillRect(-len * 0.46, wid * 0.27, len * 0.92, wid * 0.18);
    drawCoachWindows(ctx, len, wid * 0.65, 3, '#72b6d9');
  }
}

function drawGlacierExpress(ctx, role, len, wid, palette) {
  drawCarShadow(ctx, len, wid);
  ctx.fillStyle = palette.trainPrimary;
  roundRectPath(
    ctx,
    -len * 0.48,
    -wid * 0.46,
    role === 'head' ? len * 0.98 : len * 0.94,
    wid * 0.92,
    role === 'head' ? 9 : 5
  );
  ctx.fill();

  // White waist band
  ctx.fillStyle = palette.trainSecondary;
  ctx.fillRect(-len * 0.46, -wid * 0.08, len * 0.9, wid * 0.16);

  // Panoramic skylight windows along both edges
  ctx.fillStyle = '#cceeff';
  roundRectPath(ctx, -len * 0.38, -wid * 0.4, len * 0.72, wid * 0.22, 3);
  ctx.fill();
  roundRectPath(ctx, -len * 0.38, wid * 0.18, len * 0.72, wid * 0.22, 3);
  ctx.fill();

  if (role === 'head') {
    // Swiss cross emblem on roof
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-3, -wid * 0.17, 6, wid * 0.34);
    ctx.fillRect(-wid * 0.17, -3, wid * 0.34, 6);

    // Front cab glass & headlight
    ctx.fillStyle = '#1f2d3d';
    roundRectPath(ctx, len * 0.28, -wid * 0.3, len * 0.14, wid * 0.6, 3);
    ctx.fill();
    ctx.fillStyle = '#fff5a6';
    ctx.beginPath();
    ctx.arc(len * 0.46, 0, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTgv(ctx, role, len, wid, palette) {
  drawCarShadow(ctx, len, wid);
  if (role === 'head') {
    ctx.fillStyle = palette.trainPrimary;
    ctx.beginPath();
    ctx.moveTo(-len * 0.48, -wid * 0.46);
    ctx.lineTo(len * 0.18, -wid * 0.46);
    ctx.quadraticCurveTo(len * 0.56, -wid * 0.28, len * 0.56, 0);
    ctx.quadraticCurveTo(len * 0.56, wid * 0.28, len * 0.18, wid * 0.46);
    ctx.lineTo(-len * 0.48, wid * 0.46);
    ctx.closePath();
    ctx.fill();

    // Blue roof stripe + orange TGV trim
    ctx.fillStyle = palette.trainSecondary;
    ctx.fillRect(-len * 0.44, -wid * 0.26, len * 0.62, wid * 0.52);
    ctx.fillStyle = palette.trainAccent;
    ctx.fillRect(-len * 0.44, -wid * 0.32, len * 0.68, wid * 0.08);
    ctx.fillRect(-len * 0.44, wid * 0.24, len * 0.68, wid * 0.08);

    ctx.fillStyle = '#1c2a3a';
    ctx.beginPath();
    ctx.ellipse(len * 0.25, 0, len * 0.11, wid * 0.24, 0, -Math.PI / 2, Math.PI / 2);
    ctx.fill();
  } else {
    ctx.fillStyle = palette.trainPrimary;
    roundRectPath(ctx, -len * 0.48, -wid * 0.45, len * 0.96, wid * 0.9, 5);
    ctx.fill();
    ctx.fillStyle = palette.trainSecondary;
    ctx.fillRect(-len * 0.45, -wid * 0.24, len * 0.9, wid * 0.48);
    ctx.fillStyle = palette.trainAccent;
    ctx.fillRect(-len * 0.45, -wid * 0.3, len * 0.9, 2.5);
    ctx.fillRect(-len * 0.45, wid * 0.3 - 2.5, len * 0.9, 2.5);
    drawCoachWindows(ctx, len, wid * 0.72, 3, '#d7f0ff');
  }
}

function drawSantaFeDiesel(ctx, role, len, wid, palette) {
  drawCarShadow(ctx, len, wid);
  if (role === 'head') {
    // Silver body with bright red warbonnet nose
    ctx.fillStyle = palette.trainSecondary;
    roundRectPath(ctx, -len * 0.48, -wid * 0.46, len * 0.96, wid * 0.92, 6);
    ctx.fill();

    ctx.fillStyle = palette.trainPrimary;
    ctx.beginPath();
    ctx.moveTo(0, -wid * 0.46);
    ctx.lineTo(len * 0.4, -wid * 0.44);
    ctx.quadraticCurveTo(len * 0.54, 0, len * 0.4, wid * 0.44);
    ctx.lineTo(0, wid * 0.46);
    ctx.quadraticCurveTo(len * 0.12, 0, 0, -wid * 0.46);
    ctx.closePath();
    ctx.fill();

    // Golden-yellow Santa Fe pinstripe
    ctx.strokeStyle = palette.trainAccent;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Windshield & glowing Mars headlight
    ctx.fillStyle = '#222d38';
    roundRectPath(ctx, len * 0.18, -wid * 0.28, len * 0.13, wid * 0.56, 2.5);
    ctx.fill();
    ctx.fillStyle = '#fff394';
    ctx.beginPath();
    ctx.arc(len * 0.46, 0, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (role === 'car2') {
    // Classic red Western caboose at tail
    ctx.fillStyle = palette.trainPrimary;
    roundRectPath(ctx, -len * 0.46, -wid * 0.44, len * 0.92, wid * 0.88, 4);
    ctx.fill();
    ctx.fillStyle = '#f9d46c';
    roundRectPath(ctx, -len * 0.16, -wid * 0.28, len * 0.34, wid * 0.56, 3);
    ctx.fill();
  } else {
    ctx.fillStyle = palette.trainSecondary;
    roundRectPath(ctx, -len * 0.48, -wid * 0.44, len * 0.96, wid * 0.88, 4);
    ctx.fill();
    ctx.fillStyle = palette.trainPrimary;
    ctx.fillRect(-len * 0.46, -wid * 0.12, len * 0.92, wid * 0.24);
    drawCoachWindows(ctx, len, wid * 0.65, 3, '#cde7f7');
  }
}

function drawHarbourExpress(ctx, role, len, wid, palette) {
  drawCarShadow(ctx, len, wid);
  ctx.fillStyle = palette.trainPrimary;
  roundRectPath(
    ctx,
    -len * 0.48,
    -wid * 0.46,
    role === 'head' ? len * 0.98 : len * 0.95,
    wid * 0.92,
    role === 'head' ? 8 : 5
  );
  ctx.fill();

  // Deep harbour blue roof band & red MTR-inspired waist line
  ctx.fillStyle = palette.trainSecondary;
  roundRectPath(ctx, -len * 0.44, -wid * 0.28, len * 0.84, wid * 0.56, 4);
  ctx.fill();
  ctx.fillStyle = palette.trainAccent;
  ctx.fillRect(-len * 0.46, -wid * 0.46, len * 0.88, 3);
  ctx.fillRect(-len * 0.46, wid * 0.46 - 3, len * 0.88, 3);

  if (role === 'head') {
    ctx.fillStyle = '#1b2634';
    roundRectPath(ctx, len * 0.26, -wid * 0.32, len * 0.16, wid * 0.64, 4);
    ctx.fill();
    ctx.fillStyle = '#fff5b8';
    ctx.beginPath();
    ctx.arc(len * 0.46, -wid * 0.18, 2.2, 0, Math.PI * 2);
    ctx.arc(len * 0.46, wid * 0.18, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    drawCoachWindows(ctx, len, wid * 0.72, 3, '#c8ecff');
  }
}

function drawSingleCar(ctx, pose, role, len, wid, theme, distancePx) {
  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.angle);

  const p = theme.palette;
  switch (theme.trainType) {
    case 'shinkansen':
      drawShinkansen(ctx, role, len, wid, p);
      break;
    case 'steam':
      drawSteamTrain(ctx, role, len, wid, p, distancePx);
      break;
    case 'glacier':
      drawGlacierExpress(ctx, role, len, wid, p);
      break;
    case 'tgv':
      drawTgv(ctx, role, len, wid, p);
      break;
    case 'diesel':
      drawSantaFeDiesel(ctx, role, len, wid, p);
      break;
    case 'harbour':
    default:
      drawHarbourExpress(ctx, role, len, wid, p);
      break;
  }
  ctx.restore();
}

/**
 * Draw the complete 3-car train along `spline` at `headDist` pixels.
 * Returns the smokestack/roof world position so effects can emit smoke puffs.
 */
export function drawTrainOnSpline(ctx, spline, headDist, cellSize, theme, offsetX, offsetY) {
  if (!spline) return null;

  const carLen = Math.max(24, cellSize * 0.44);
  const carWid = Math.max(14, cellSize * 0.25);
  const spacing = carLen * 1.12;
  const emergeThreshold = -carLen * 0.15;

  const distHead = headDist;
  const distCar1 = headDist - spacing;
  const distCar2 = headDist - spacing * 2;

  const headPose = spline.sampleAtDistance(distHead);
  const showCar1 = distCar1 >= emergeThreshold;
  const showCar2 = distCar2 >= emergeThreshold;
  const car1Pose = showCar1 ? spline.sampleAtDistance(distCar1) : null;
  const car2Pose = showCar2 ? spline.sampleAtDistance(distCar2) : null;

  ctx.save();
  ctx.translate(offsetX, offsetY);

  if (car1Pose && car2Pose) {
    drawCoupler(ctx, car2Pose, car1Pose);
  }
  if (car1Pose) {
    drawCoupler(ctx, car1Pose, headPose);
  }

  if (car2Pose) {
    drawSingleCar(ctx, car2Pose, 'car2', carLen * 0.92, carWid * 0.94, theme, headDist);
  }
  if (car1Pose) {
    drawSingleCar(ctx, car1Pose, 'car1', carLen * 0.94, carWid * 0.96, theme, headDist);
  }
  drawSingleCar(ctx, headPose, 'head', carLen, carWid, theme, headDist);

  ctx.restore();

  // Compute smokestack/chimney position in canvas coords
  const chimneyOffset = theme.trainType === 'steam' ? carLen * 0.28 : 0;
  return {
    x: offsetX + headPose.x + Math.cos(headPose.angle) * chimneyOffset,
    y: offsetY + headPose.y + Math.sin(headPose.angle) * chimneyOffset,
    headX: offsetX + headPose.x,
    headY: offsetY + headPose.y,
  };
}
