import { DIR, DIR_DX, DIR_DY, TILE_TYPE } from '../core/constants.js';
import { getRotatedConnections, isRotatableTrack } from '../core/tiles.js';
import { makePairKey } from '../core/solver.js';

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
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

export function computeBoardLayout(canvasWidth, canvasHeight, cols, rows) {
  const padX = Math.max(24, canvasWidth * 0.045);
  const padY = Math.max(20, canvasHeight * 0.055);
  const availW = canvasWidth - padX * 2;
  const availH = canvasHeight - padY * 2;
  const cellSize = Math.floor(Math.min(availW / cols, availH / rows));
  const boardW = cellSize * cols;
  const boardH = cellSize * rows;
  const offsetX = Math.floor((canvasWidth - boardW) / 2);
  const offsetY = Math.floor((canvasHeight - boardH) / 2);
  return { cellSize, boardW, boardH, offsetX, offsetY };
}

function drawWaterCell(ctx, x, y, S, palette, timeSec, isHorizontalRiver = true) {
  ctx.save();
  ctx.fillStyle = palette.water;
  ctx.fillRect(x, y, S, S);

  ctx.strokeStyle = palette.waterRipple;
  ctx.lineWidth = Math.max(1.5, S * 0.025);
  ctx.lineCap = 'round';
  const shift = (timeSec * 14) % (S * 0.45);
  for (let i = 0; i < 3; i += 1) {
    const wavePos = y + S * (0.25 + i * 0.25);
    const waveX = x + S * 0.14 + ((shift + i * 11) % (S * 0.35));
    ctx.beginPath();
    if (isHorizontalRiver) {
      ctx.moveTo(waveX, wavePos);
      ctx.quadraticCurveTo(waveX + S * 0.14, wavePos - S * 0.04, waveX + S * 0.28, wavePos);
    } else {
      const vx = x + S * (0.25 + i * 0.25);
      const vy = y + S * 0.14 + ((shift + i * 11) % (S * 0.35));
      ctx.moveTo(vx, vy);
      ctx.quadraticCurveTo(vx + S * 0.04, vy + S * 0.14, vx, vy + S * 0.28);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawBridgeDeck(ctx, S, palette, bridgeStyle) {
  const half = S * 0.5;
  ctx.save();
  if (bridgeStyle === 'red_arch') {
    ctx.fillStyle = '#cf3f4e';
    ctx.fillRect(-S * 0.24, -half, S * 0.48, S);
    ctx.fillStyle = '#a82838';
    ctx.fillRect(-S * 0.27, -half, S * 0.06, S);
    ctx.fillRect(S * 0.21, -half, S * 0.06, S);
  } else if (bridgeStyle === 'stone' || bridgeStyle === 'viaduct') {
    ctx.fillStyle = '#d7cfc2';
    ctx.fillRect(-S * 0.25, -half, S * 0.5, S);
    ctx.fillStyle = '#aba192';
    ctx.fillRect(-S * 0.27, -half, S * 0.06, S);
    ctx.fillRect(S * 0.21, -half, S * 0.06, S);
  } else if (bridgeStyle === 'cable') {
    ctx.fillStyle = '#cfd8e3';
    ctx.fillRect(-S * 0.24, -half, S * 0.48, S);
    ctx.fillStyle = '#2563a6';
    ctx.fillRect(-S * 0.27, -half, S * 0.05, S);
    ctx.fillRect(S * 0.22, -half, S * 0.05, S);
  } else {
    // Western wood trestle bridge
    ctx.fillStyle = '#b9824f';
    ctx.fillRect(-S * 0.23, -half, S * 0.46, S);
    ctx.fillStyle = '#8b5930';
    ctx.fillRect(-S * 0.26, -half, S * 0.05, S);
    ctx.fillRect(S * 0.21, -half, S * 0.05, S);
  }
  ctx.restore();
}

function drawStraightRail(ctx, S, palette, energized) {
  const half = S * 0.5;
  const gauge = S * 0.14;
  const railW = Math.max(2.5, S * 0.045);

  if (energized) {
    ctx.save();
    ctx.strokeStyle = palette.energizedGlow;
    ctx.globalAlpha = 0.36;
    ctx.lineWidth = S * 0.36;
    ctx.beginPath();
    ctx.moveTo(0, -half);
    ctx.lineTo(0, half);
    ctx.stroke();
    ctx.restore();
  }

  // Ballast bed
  ctx.fillStyle = palette.tileTrackBed;
  ctx.globalAlpha = 0.3;
  ctx.fillRect(-S * 0.18, -half, S * 0.36, S);
  ctx.globalAlpha = 1;

  // Wooden sleepers
  ctx.fillStyle = palette.sleeperColor;
  const sleeperCount = 5;
  for (let i = 0; i < sleeperCount; i += 1) {
    const sy = -half + S * ((i + 0.5) / sleeperCount);
    roundRect(ctx, -S * 0.18, sy - S * 0.032, S * 0.36, S * 0.064, 2);
    ctx.fill();
  }

  // Steel rails
  ctx.strokeStyle = energized ? '#ffe073' : palette.railColor;
  ctx.lineWidth = railW;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(-gauge, -half);
  ctx.lineTo(-gauge, half);
  ctx.moveTo(gauge, -half);
  ctx.lineTo(gauge, half);
  ctx.stroke();

  if (energized) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.2, railW * 0.35);
    ctx.beginPath();
    ctx.moveTo(-gauge, -half);
    ctx.lineTo(-gauge, half);
    ctx.moveTo(gauge, -half);
    ctx.lineTo(gauge, half);
    ctx.stroke();
  }
}

function drawCurveArc(ctx, S, palette, energized, cornerX, cornerY, startAng, endAng) {
  const rMid = S * 0.5;
  const gauge = S * 0.14;
  const railW = Math.max(2.5, S * 0.045);

  if (energized) {
    ctx.save();
    ctx.strokeStyle = palette.energizedGlow;
    ctx.globalAlpha = 0.36;
    ctx.lineWidth = S * 0.36;
    ctx.beginPath();
    ctx.arc(cornerX, cornerY, rMid, startAng, endAng);
    ctx.stroke();
    ctx.restore();
  }

  // Ballast bed
  ctx.save();
  ctx.strokeStyle = palette.tileTrackBed;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = S * 0.36;
  ctx.beginPath();
  ctx.arc(cornerX, cornerY, rMid, startAng, endAng);
  ctx.stroke();
  ctx.restore();

  // Sleepers radially along arc
  ctx.fillStyle = palette.sleeperColor;
  const sleeperCount = 5;
  for (let i = 0; i < sleeperCount; i += 1) {
    const t = (i + 0.5) / sleeperCount;
    const a = startAng + (endAng - startAng) * t;
    const sx = cornerX + Math.cos(a) * rMid;
    const sy = cornerY + Math.sin(a) * rMid;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(a);
    roundRect(ctx, -S * 0.18, -S * 0.032, S * 0.36, S * 0.064, 2);
    ctx.fill();
    ctx.restore();
  }

  // Inner and outer rails
  ctx.strokeStyle = energized ? '#ffe073' : palette.railColor;
  ctx.lineWidth = railW;
  ctx.beginPath();
  ctx.arc(cornerX, cornerY, rMid - gauge, startAng, endAng);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cornerX, cornerY, rMid + gauge, startAng, endAng);
  ctx.stroke();

  if (energized) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.2, railW * 0.35);
    ctx.beginPath();
    ctx.arc(cornerX, cornerY, rMid - gauge, startAng, endAng);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cornerX, cornerY, rMid + gauge, startAng, endAng);
    ctx.stroke();
  }
}

function drawTrackGeometry(ctx, tile, S, palette, energizedPairs, bridgeStyle) {
  const half = S * 0.5;
  const pairs = getRotatedConnections(tile.type, tile.rotation);

  if (tile.isBridge) {
    drawBridgeDeck(ctx, S, palette, bridgeStyle);
  }

  if (tile.type === TILE_TYPE.STRAIGHT) {
    const key = makePairKey(tile.x, tile.y, pairs[0][0], pairs[0][1]);
    drawStraightRail(ctx, S, palette, energizedPairs.has(key));
    return;
  }

  if (tile.type === TILE_TYPE.CURVE) {
    const key = makePairKey(tile.x, tile.y, pairs[0][0], pairs[0][1]);
    // Unrotated curve connects NORTH (0,-half) and EAST (half,0): corner (+half, -half), angle PI/2 .. PI
    drawCurveArc(ctx, S, palette, energizedPairs.has(key), half, -half, Math.PI / 2, Math.PI);
    return;
  }

  if (tile.type === TILE_TYPE.DUAL_CURVE) {
    const key1 = makePairKey(tile.x, tile.y, pairs[0][0], pairs[0][1]);
    const key2 = makePairKey(tile.x, tile.y, pairs[1][0], pairs[1][1]);
    drawCurveArc(ctx, S, palette, energizedPairs.has(key1), half, -half, Math.PI / 2, Math.PI);
    drawCurveArc(ctx, S, palette, energizedPairs.has(key2), -half, half, -Math.PI / 2, 0);
    return;
  }

  if (tile.type === TILE_TYPE.CROSS) {
    const keyV = makePairKey(tile.x, tile.y, pairs[0][0], pairs[0][1]);
    const keyH = makePairKey(tile.x, tile.y, pairs[1][0], pairs[1][1]);
    drawStraightRail(ctx, S, palette, energizedPairs.has(keyV));
    ctx.save();
    ctx.rotate(Math.PI / 2);
    drawStraightRail(ctx, S, palette, energizedPairs.has(keyH));
    ctx.restore();
  }
}

function drawStationTile(ctx, tile, S, theme, energized, timeSec, isEnd) {
  const p = theme.palette;
  const dir = isEnd ? tile.entryDir : tile.exitDir;
  const half = S * 0.5;
  const gauge = S * 0.14;

  // Stub track connecting center to exit/entry port
  ctx.save();
  const portAngle = (dir * Math.PI) / 2; // 0=N -> wait: dir=0 N means -Y, dir=1 E means +X
  // Using same convention: straight stub drawn toward NORTH (0, -half) rotated by dir*PI/2
  ctx.rotate(portAngle);
  if (energized) {
    ctx.strokeStyle = p.energizedGlow;
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = S * 0.34;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -half);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = p.sleeperColor;
  for (let i = 0; i < 3; i += 1) {
    const sy = -S * 0.12 - i * S * 0.14;
    roundRect(ctx, -S * 0.17, sy - S * 0.03, S * 0.34, S * 0.06, 2);
    ctx.fill();
  }
  ctx.strokeStyle = energized ? '#ffe073' : p.railColor;
  ctx.lineWidth = Math.max(2.5, S * 0.045);
  ctx.beginPath();
  ctx.moveTo(-gauge, 0);
  ctx.lineTo(-gauge, -half);
  ctx.moveTo(gauge, 0);
  ctx.lineTo(gauge, -half);
  ctx.stroke();
  ctx.restore();

  // Station platform & charming miniature station house
  const boxW = S * 0.62;
  const boxH = S * 0.44;
  // Offset building slightly away from track exit side so train emerges cleanly from canopy
  const offX = -DIR_DX[dir] * S * 0.14;
  const offY = -DIR_DY[dir] * S * 0.14;

  ctx.save();
  ctx.translate(offX, offY);

  // Drop shadow
  ctx.fillStyle = 'rgba(20, 28, 38, 0.22)';
  roundRect(ctx, -boxW / 2 + 2, -boxH / 2 + 4, boxW, boxH, 7);
  ctx.fill();

  // Station walls
  ctx.fillStyle = p.stationWall;
  roundRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 7);
  ctx.fill();
  ctx.strokeStyle = '#5c4b3c';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Pitched roof
  ctx.fillStyle = isEnd ? '#2e8b57' : p.stationRoof;
  roundRect(ctx, -boxW / 2 - 3, -boxH / 2 - 4, boxW + 6, boxH * 0.56, 6);
  ctx.fill();

  // Warm glowing station windows
  ctx.fillStyle = energized ? '#ffe066' : '#ffcf87';
  roundRect(ctx, -boxW * 0.34, boxH * 0.08, boxW * 0.22, boxH * 0.28, 2);
  ctx.fill();
  roundRect(ctx, boxW * 0.12, boxH * 0.08, boxW * 0.22, boxH * 0.28, 2);
  ctx.fill();

  // Station label pill
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${Math.max(10, Math.round(S * 0.145))}px "Fredoka", "Noto Sans TC", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isEnd ? '終點' : '出發', 0, -boxH * 0.24);

  // Animated flag on destination / departure roof
  const wave = Math.sin(timeSec * 4) * 2.5;
  ctx.strokeStyle = '#4a3d33';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(boxW * 0.34, -boxH * 0.45);
  ctx.lineTo(boxW * 0.34, -boxH * 0.88);
  ctx.stroke();

  ctx.fillStyle = isEnd ? '#ffd166' : '#ffffff';
  ctx.beginPath();
  ctx.moveTo(boxW * 0.34, -boxH * 0.88);
  ctx.lineTo(boxW * 0.34 + S * 0.16, -boxH * 0.78 + wave);
  ctx.lineTo(boxW * 0.34, -boxH * 0.65);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawWaypointBadge(ctx, S, isEnergized, timeSec) {
  ctx.save();
  const bx = -S * 0.29;
  const by = -S * 0.29;
  const pulse = isEnergized ? 1 + Math.sin(timeSec * 5) * 0.08 : 1;

  ctx.translate(bx, by);
  ctx.scale(pulse, pulse);

  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.arc(1.5, 2.5, S * 0.145, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isEnergized ? '#ffd166' : '#fff7dc';
  ctx.beginPath();
  ctx.arc(0, 0, S * 0.145, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = isEnergized ? '#d97706' : '#c79c3d';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Star symbol
  ctx.fillStyle = isEnergized ? '#e8590c' : '#d49a1a';
  const spikes = 5;
  const outerR = S * 0.095;
  const innerR = S * 0.044;
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / spikes;
  ctx.beginPath();
  ctx.moveTo(0, -outerR);
  for (let i = 0; i < spikes; i += 1) {
    ctx.lineTo(Math.cos(rot) * outerR, Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(Math.cos(rot) * innerR, Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSceneryIllustration(ctx, kind, S, timeSec) {
  ctx.save();
  switch (kind) {
    case 'sakura': {
      ctx.fillStyle = '#734b35';
      ctx.fillRect(-S * 0.05, S * 0.04, S * 0.1, S * 0.28);
      const puffs = [
        [0, -S * 0.1, S * 0.22, '#ffadc8'],
        [-S * 0.15, 0, S * 0.17, '#ff98b9'],
        [S * 0.15, -S * 0.02, S * 0.16, '#ffb8cf'],
        [0, -S * 0.2, S * 0.14, '#ffc8da'],
      ];
      for (const [px, py, pr, col] of puffs) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'torii': {
      ctx.fillStyle = '#d9383a';
      ctx.fillRect(-S * 0.2, -S * 0.16, S * 0.07, S * 0.44);
      ctx.fillRect(S * 0.13, -S * 0.16, S * 0.07, S * 0.44);
      roundRect(ctx, -S * 0.28, -S * 0.24, S * 0.56, S * 0.08, 3);
      ctx.fill();
      ctx.fillRect(-S * 0.22, -S * 0.08, S * 0.44, S * 0.055);
      break;
    }
    case 'fuji_pond': {
      ctx.fillStyle = '#5c7c9e';
      ctx.beginPath();
      ctx.moveTo(-S * 0.34, S * 0.1);
      ctx.lineTo(-S * 0.08, -S * 0.26);
      ctx.lineTo(S * 0.08, -S * 0.26);
      ctx.lineTo(S * 0.34, S * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(-S * 0.14, -S * 0.14);
      ctx.lineTo(-S * 0.08, -S * 0.26);
      ctx.lineTo(S * 0.08, -S * 0.26);
      ctx.lineTo(S * 0.14, -S * 0.14);
      ctx.lineTo(S * 0.05, -S * 0.1);
      ctx.lineTo(-S * 0.04, -S * 0.14);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#6ec4e8';
      ctx.beginPath();
      ctx.ellipse(0, S * 0.22, S * 0.32, S * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'pagoda': {
      ctx.fillStyle = '#b93c34';
      for (let i = 0; i < 3; i += 1) {
        const w = S * (0.48 - i * 0.1);
        const y = S * (0.14 - i * 0.16);
        ctx.fillStyle = '#f5ead6';
        ctx.fillRect(-w * 0.34, y, w * 0.68, S * 0.12);
        ctx.fillStyle = '#c43a35';
        ctx.beginPath();
        ctx.moveTo(-w * 0.55, y + S * 0.02);
        ctx.lineTo(0, y - S * 0.09);
        ctx.lineTo(w * 0.55, y + S * 0.02);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'big_ben': {
      ctx.fillStyle = '#d4b483';
      ctx.fillRect(-S * 0.13, -S * 0.18, S * 0.26, S * 0.48);
      ctx.fillStyle = '#4c5b6e';
      ctx.beginPath();
      ctx.moveTo(-S * 0.16, -S * 0.18);
      ctx.lineTo(0, -S * 0.36);
      ctx.lineTo(S * 0.16, -S * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff9e6';
      ctx.beginPath();
      ctx.arc(0, -S * 0.06, S * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4a3c2f';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      break;
    }
    case 'sheep': {
      ctx.fillStyle = '#ffffff';
      const wool = [
        [0, 0, S * 0.15],
        [-S * 0.1, 0.02 * S, S * 0.11],
        [S * 0.1, 0.02 * S, S * 0.11],
        [0, -S * 0.08, S * 0.11],
      ];
      for (const [wx, wy, wr] of wool) {
        ctx.beginPath();
        ctx.arc(wx, wy, wr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#3b3733';
      ctx.beginPath();
      ctx.arc(-S * 0.15, -S * 0.02, S * 0.075, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-S * 0.09, S * 0.12, 3, S * 0.09);
      ctx.fillRect(S * 0.06, S * 0.12, 3, S * 0.09);
      break;
    }
    case 'oak':
    case 'green_hill': {
      ctx.fillStyle = '#6f4b32';
      ctx.fillRect(-S * 0.05, S * 0.06, S * 0.1, S * 0.24);
      ctx.fillStyle = '#5fa148';
      ctx.beginPath();
      ctx.arc(0, -S * 0.06, S * 0.22, 0, Math.PI * 2);
      ctx.arc(-S * 0.13, S * 0.02, S * 0.14, 0, Math.PI * 2);
      ctx.arc(S * 0.13, S * 0.02, S * 0.14, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'cottage':
    case 'chalet':
    case 'ranch_barn': {
      const wallCol = kind === 'ranch_barn' ? '#c94538' : '#f7ead4';
      const roofCol = kind === 'chalet' ? '#8c5a38' : kind === 'cottage' ? '#b88c52' : '#733228';
      ctx.fillStyle = wallCol;
      roundRect(ctx, -S * 0.22, -S * 0.04, S * 0.44, S * 0.3, 3);
      ctx.fill();
      ctx.fillStyle = roofCol;
      ctx.beginPath();
      ctx.moveTo(-S * 0.28, -S * 0.02);
      ctx.lineTo(0, -S * 0.26);
      ctx.lineTo(S * 0.28, -S * 0.02);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffe48f';
      ctx.fillRect(-S * 0.12, S * 0.04, S * 0.1, S * 0.1);
      ctx.fillRect(S * 0.04, S * 0.04, S * 0.1, S * 0.1);
      break;
    }
    case 'alpine_pine': {
      ctx.fillStyle = '#6b472f';
      ctx.fillRect(-S * 0.04, S * 0.14, S * 0.08, S * 0.16);
      ctx.fillStyle = '#2d6a4f';
      ctx.beginPath();
      ctx.moveTo(-S * 0.24, S * 0.16);
      ctx.lineTo(0, -S * 0.26);
      ctx.lineTo(S * 0.24, S * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(-S * 0.11, -S * 0.08);
      ctx.lineTo(0, -S * 0.26);
      ctx.lineTo(S * 0.11, -S * 0.08);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'snow_peak': {
      ctx.fillStyle = '#7390a8';
      ctx.beginPath();
      ctx.moveTo(-S * 0.34, S * 0.26);
      ctx.lineTo(-S * 0.06, -S * 0.28);
      ctx.lineTo(S * 0.26, S * 0.26);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(-S * 0.16, -S * 0.08);
      ctx.lineTo(-S * 0.06, -S * 0.28);
      ctx.lineTo(S * 0.06, -S * 0.06);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'snowman': {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, S * 0.12, S * 0.15, 0, Math.PI * 2);
      ctx.arc(0, -S * 0.08, S * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d9383a';
      ctx.fillRect(-S * 0.09, 0, S * 0.18, S * 0.05);
      ctx.fillStyle = '#f77f00';
      ctx.beginPath();
      ctx.moveTo(0, -S * 0.09);
      ctx.lineTo(S * 0.1, -S * 0.07);
      ctx.lineTo(0, -S * 0.05);
      ctx.fill();
      break;
    }
    case 'eiffel': {
      ctx.strokeStyle = '#6f5c4e';
      ctx.lineWidth = Math.max(2, S * 0.035);
      ctx.beginPath();
      ctx.moveTo(-S * 0.22, S * 0.28);
      ctx.quadraticCurveTo(-S * 0.04, 0, 0, -S * 0.32);
      ctx.quadraticCurveTo(S * 0.04, 0, S * 0.22, S * 0.28);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-S * 0.13, S * 0.08);
      ctx.lineTo(S * 0.13, S * 0.08);
      ctx.moveTo(-S * 0.08, -S * 0.06);
      ctx.lineTo(S * 0.08, -S * 0.06);
      ctx.stroke();
      break;
    }
    case 'lavender': {
      for (let row = -1; row <= 1; row += 1) {
        ctx.fillStyle = '#6a9c46';
        ctx.fillRect(-S * 0.28, row * S * 0.14 + S * 0.02, S * 0.56, S * 0.04);
        ctx.fillStyle = '#9763c7';
        for (let i = -2; i <= 2; i += 1) {
          ctx.beginPath();
          ctx.arc(i * S * 0.11, row * S * 0.14, S * 0.055, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'sunflower': {
      const positions = [
        [-S * 0.12, S * 0.05],
        [S * 0.14, -S * 0.08],
      ];
      for (const [fx, fy] of positions) {
        ctx.fillStyle = '#4e8a3e';
        ctx.fillRect(fx - 1.5, fy, 3, S * 0.22);
        ctx.fillStyle = '#f9c72f';
        ctx.beginPath();
        ctx.arc(fx, fy, S * 0.11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#5c3c24';
        ctx.beginPath();
        ctx.arc(fx, fy, S * 0.055, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'windmill': {
      ctx.fillStyle = '#f6ebd8';
      ctx.beginPath();
      ctx.moveTo(-S * 0.14, S * 0.28);
      ctx.lineTo(-S * 0.08, -S * 0.14);
      ctx.lineTo(S * 0.08, -S * 0.14);
      ctx.lineTo(S * 0.14, S * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.save();
      ctx.translate(0, -S * 0.1);
      ctx.rotate(timeSec * 1.1);
      ctx.strokeStyle = '#7a5233';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 4; i += 1) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -S * 0.24);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'cactus': {
      ctx.fillStyle = '#47894b';
      roundRect(ctx, -S * 0.06, -S * 0.26, S * 0.12, S * 0.52, 5);
      ctx.fill();
      roundRect(ctx, -S * 0.2, -S * 0.1, S * 0.16, S * 0.09, 4);
      ctx.fill();
      roundRect(ctx, -S * 0.2, -S * 0.2, S * 0.08, S * 0.16, 4);
      ctx.fill();
      roundRect(ctx, S * 0.04, -S * 0.04, S * 0.16, S * 0.09, 4);
      ctx.fill();
      roundRect(ctx, S * 0.12, -S * 0.16, S * 0.08, S * 0.18, 4);
      ctx.fill();
      break;
    }
    case 'canyon_mesa': {
      ctx.fillStyle = '#c8643b';
      ctx.beginPath();
      ctx.moveTo(-S * 0.34, S * 0.26);
      ctx.lineTo(-S * 0.2, -S * 0.18);
      ctx.lineTo(S * 0.2, -S * 0.18);
      ctx.lineTo(S * 0.34, S * 0.26);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e08955';
      ctx.fillRect(-S * 0.24, 0, S * 0.48, S * 0.07);
      break;
    }
    case 'water_tower': {
      ctx.strokeStyle = '#6f4e32';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-S * 0.12, S * 0.28);
      ctx.lineTo(-S * 0.08, -S * 0.02);
      ctx.moveTo(S * 0.12, S * 0.28);
      ctx.lineTo(S * 0.08, -S * 0.02);
      ctx.stroke();
      ctx.fillStyle = '#b47a49';
      roundRect(ctx, -S * 0.15, -S * 0.22, S * 0.3, S * 0.22, 3);
      ctx.fill();
      ctx.fillStyle = '#7c4c29';
      ctx.beginPath();
      ctx.moveTo(-S * 0.18, -S * 0.22);
      ctx.lineTo(0, -S * 0.33);
      ctx.lineTo(S * 0.18, -S * 0.22);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'junk_boat': {
      const bob = Math.sin(timeSec * 2.5) * 2;
      ctx.fillStyle = '#4ba3cf';
      roundRect(ctx, -S * 0.38, -S * 0.38, S * 0.76, S * 0.76, 8);
      ctx.fill();
      ctx.translate(0, bob);
      ctx.fillStyle = '#754c2e';
      ctx.beginPath();
      ctx.moveTo(-S * 0.22, S * 0.08);
      ctx.lineTo(S * 0.24, S * 0.08);
      ctx.lineTo(S * 0.14, S * 0.2);
      ctx.lineTo(-S * 0.14, S * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#d93d4c';
      ctx.beginPath();
      ctx.moveTo(-S * 0.02, S * 0.06);
      ctx.lineTo(-S * 0.02, -S * 0.26);
      ctx.lineTo(S * 0.18, -S * 0.08);
      ctx.lineTo(S * 0.14, S * 0.06);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'bauhinia': {
      ctx.fillStyle = '#6f4e37';
      ctx.fillRect(-S * 0.04, S * 0.05, S * 0.08, S * 0.25);
      ctx.fillStyle = '#539e5a';
      ctx.beginPath();
      ctx.arc(0, -S * 0.05, S * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e0589c';
      const dots = [[-S * 0.09, -S * 0.1], [S * 0.09, -S * 0.02], [0, -S * 0.17], [-S * 0.04, S * 0.03]];
      for (const [dx, dy] of dots) {
        ctx.beginPath();
        ctx.arc(dx, dy, S * 0.048, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'harbour_tower': {
      ctx.fillStyle = '#5d8aa8';
      ctx.fillRect(-S * 0.24, -S * 0.16, S * 0.18, S * 0.44);
      ctx.fillStyle = '#73a5c6';
      ctx.fillRect(-S * 0.02, -S * 0.28, S * 0.2, S * 0.56);
      ctx.fillStyle = '#ffe999';
      for (let r = 0; r < 3; r += 1) {
        ctx.fillRect(-S * 0.2, -S * 0.1 + r * S * 0.1, S * 0.1, S * 0.04);
        ctx.fillRect(S * 0.02, -S * 0.2 + r * S * 0.12, S * 0.12, S * 0.045);
      }
      break;
    }
    default: {
      ctx.fillStyle = '#64a652';
      ctx.beginPath();
      ctx.arc(0, 0, S * 0.18, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}

export function drawBoard(ctx, board, evalResult, layout, options) {
  const { cellSize: S, boardW, boardH, offsetX, offsetY } = layout;
  const p = board.theme.palette;
  const {
    cursor = { x: 0, y: 0, active: false },
    gamepadConnected = false,
    timeSec = 0,
    phase = 'PUZZLE',
  } = options;

  ctx.save();
  ctx.translate(offsetX, offsetY);

  // Wooden diorama board tray beneath tiles
  ctx.fillStyle = 'rgba(42, 34, 24, 0.18)';
  roundRect(ctx, -10, -4, boardW + 20, boardH + 22, 22);
  ctx.fill();

  ctx.fillStyle = p.frameBg;
  roundRect(ctx, -12, -12, boardW + 24, boardH + 24, 20);
  ctx.fill();
  ctx.strokeStyle = '#d7c5a9';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Clip interior meadow
  ctx.save();
  roundRect(ctx, 0, 0, boardW, boardH, 12);
  ctx.clip();

  // Alternating soft meadow checkerboard & water tiles
  for (let y = 0; y < board.rows; y += 1) {
    for (let x = 0; x < board.cols; x += 1) {
      const tile = board.grid[y][x];
      const px = x * S;
      const py = y * S;
      if (tile && tile.isWater) {
        const horizRiver = tile.isBridge ? tile.solutionRotation % 2 === 0 : true;
        drawWaterCell(ctx, px, py, S, p, timeSec, horizRiver);
      } else {
        ctx.fillStyle = (x + y) % 2 === 0 ? p.boardBg : p.boardAlt;
        ctx.fillRect(px, py, S, S);
      }
    }
  }

  // Draw individual tiles
  for (let y = 0; y < board.rows; y += 1) {
    for (let x = 0; x < board.cols; x += 1) {
      const tile = board.grid[y][x];
      if (!tile) continue;

      const cx = (x + 0.5) * S;
      const cy = (y + 0.5) * S;
      const key = `${x},${y}`;
      const isEnergized = evalResult.energizedTiles.has(key);
      const isSelected = cursor.active && cursor.x === x && cursor.y === y;
      const lift = isSelected && isRotatableTrack(tile) && phase === 'PUZZLE' ? -2.5 : 0;

      ctx.save();
      ctx.translate(cx, cy + lift);

      if (tile.type === TILE_TYPE.SCENERY) {
        if (tile.sceneryKind !== 'river_bank') {
          drawSceneryIllustration(ctx, tile.sceneryKind, S, timeSec);
        }
      } else if (tile.type === TILE_TYPE.START) {
        drawStationTile(ctx, tile, S, board.theme, isEnergized, timeSec, false);
      } else if (tile.type === TILE_TYPE.END) {
        drawStationTile(ctx, tile, S, board.theme, isEnergized, timeSec, true);
      } else {
        // Rotatable track wooden toy block!
        const pad = Math.max(4, S * 0.055);
        const bw = S - pad * 2;

        if (!tile.isBridge) {
          // 3D wooden base lip
          ctx.fillStyle = 'rgba(35, 28, 18, 0.16)';
          roundRect(ctx, -bw / 2 + 1, -bw / 2 + 4, bw, bw, 10);
          ctx.fill();

          ctx.fillStyle = p.tileWoodShadow;
          roundRect(ctx, -bw / 2, -bw / 2 + 3, bw, bw, 10);
          ctx.fill();

          ctx.fillStyle = p.tileWood;
          roundRect(ctx, -bw / 2, -bw / 2, bw, bw, 10);
          ctx.fill();

          ctx.strokeStyle = isEnergized ? p.energizedGlow : 'rgba(130, 96, 56, 0.25)';
          ctx.lineWidth = isEnergized ? 2 : 1.2;
          ctx.stroke();

          // Subtle wooden toy corner pins
          ctx.fillStyle = 'rgba(140, 100, 56, 0.25)';
          const pin = bw * 0.37;
          for (const [px, py] of [[-pin, -pin], [pin, -pin], [-pin, pin], [pin, pin]]) {
            ctx.beginPath();
            ctx.arc(px, py, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Rotate track graphics using continuous angle!
        ctx.save();
        ctx.rotate(tile.currentAngle);
        drawTrackGeometry(ctx, tile, S, p, evalResult.energizedPairs, board.theme.bridgeStyle);
        ctx.restore();

        if (tile.isWaypoint) {
          drawWaypointBadge(ctx, S, isEnergized, timeSec);
        }
      }

      // Draw crisp Xbox / Keyboard selection frame
      if (isSelected && phase === 'PUZZLE') {
        const selPad = Math.max(2, S * 0.03);
        const sw = S - selPad * 2;
        const pulseAlpha = 0.78 + Math.sin(timeSec * 6) * 0.22;
        ctx.strokeStyle = `rgba(245, 158, 11, ${pulseAlpha.toFixed(2)})`;
        ctx.lineWidth = Math.max(3, S * 0.048);
        roundRect(ctx, -sw / 2, -sw / 2, sw, sw, 11);
        ctx.stroke();

        if (gamepadConnected && isRotatableTrack(tile)) {
          // Helpful miniature Xbox [A] badge on selected block
          const bx = sw * 0.33;
          const by = sw * 0.33;
          ctx.fillStyle = '#15803d';
          ctx.beginPath();
          ctx.arc(bx, by, S * 0.11, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${Math.max(9, Math.round(S * 0.11))}px "Fredoka", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('A', bx, by + 0.5);
        }
      }

      ctx.restore();
    }
  }

  ctx.restore();
  ctx.restore();
}
