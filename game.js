(() => {
  "use strict";

  /* ==========================================================================
     1. GAME INITIALIZATION
     Canvas setup, shared state, constants, and main animation loop.
     ========================================================================== */
  const GameInit = {
    STORAGE_KEY: "bridge_racer_best_score",
    WIDTH: 900,
    HEIGHT: 620,
    ROAD_LEFT: 205,
    ROAD_RIGHT: 695,
    LANE_COUNT: 4,

    canvas: null,
    ctx: null,
    rafId: null,
    lastTime: 0,

    state: null,

    createInitialState() {
      return {
        mode: "start", // "start" | "playing" | "paused" | "levelClear" | "gameOver"
        score: 0,
        bestScore: Number(localStorage.getItem(this.STORAGE_KEY) || 0),
        lives: 3,
        levelIndex: 0,
        distance: 0,
        roadOffset: 0,
        spawnTimer: 0,
        pickupTimer: 2.2,
        boostTimer: 0,
        invulnTimer: 0,
        shakeTimer: 0,
        flashTimer: 0,
        camX: 0,
        timeLimit: 0,
        timeRemaining: 0,
        falling: false,
        fallTimer: 0,
        fallSpin: 0,
        loseReason: "",
        elapsed: 0,
        player: {
          x: this.WIDTH / 2,
          y: this.HEIGHT - 120,
          width: 44,
          height: 78,
          vx: 0,
          speed: 260,
          maxSpeed: 540,
          minSpeed: 150,
          tilt: 0,
          color: "#ff4d3a",
        },
        enemies: [],
        pickups: [],
        obstacles: [],
        obstacleTimer: 3.0,
        gaps: [],
        gapTimer: 4.5,
        particles: [],
        popups: [],
        tutorial: {
          accelerated: false,
          bridgeActivated: false,
          gapCrossed: false,
        },
      };
    },

    init() {
      this.canvas = document.getElementById("gameCanvas");
      this.ctx = this.canvas.getContext("2d");
      this.canvas.width = this.WIDTH;
      this.canvas.height = this.HEIGHT;

      this.state = this.createInitialState();

      Controls.init();
      UIManager.init();
      UIManager.showScreen("start");
      UIManager.updateHUD(this.state);

      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame((ts) => this.loop(ts));
    },

    startNewGame(levelIndex = 0) {
      const best = this.state.bestScore;
      this.state = this.createInitialState();
      this.state.bestScore = best;
      this.state.mode = "playing";
      LevelManager.applyLevel(this.state, levelIndex);
      UIManager.showScreen("playing");
      UIManager.updateHUD(this.state);
      SoundManager.playClick();
    },

    togglePause() {
      if (this.state.mode === "playing") {
        this.state.mode = "paused";
        SoundManager.stopEngine();
        SoundManager.stopMusic();
        UIManager.showScreen("paused");
      } else if (this.state.mode === "paused") {
        this.state.mode = "playing";
        this.lastTime = performance.now();
        UIManager.showScreen("playing");
      }
    },

    advanceLevel() {
      const nextIdx = (this.state.levelIndex + 1) % LevelManager.levels.length;
      LevelManager.applyLevel(this.state, nextIdx);
      this.state.mode = "playing";
      this.lastTime = performance.now();
      UIManager.showScreen("playing");
      UIManager.updateHUD(this.state);
    },

    update(dt) {
      const s = this.state;
      s.elapsed += dt;

      if (s.mode !== "playing") {
        // Gentle animated background while on overlays
        s.roadOffset = (s.roadOffset + 95 * dt) % 120;
        return;
      }

      const level = LevelManager.getCurrentLevel(s);

      // Handle falling-into-gap animation before transitioning to Game Over
      if (s.falling) {
        s.fallTimer += dt;
        s.fallSpin += dt * 4.5;
        s.player.speed = Math.max(0, s.player.speed - 240 * dt);
        s.roadOffset = (s.roadOffset + s.player.speed * 0.25 * dt) % 120;
        for (let i = s.particles.length - 1; i >= 0; i--) {
          const pt = s.particles[i];
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          pt.life -= dt;
          if (pt.life <= 0) s.particles.splice(i, 1);
        }
        if (s.fallTimer >= 0.95) {
          s.falling = false;
          s.lives = 0;
          s.loseReason = "You fell into the gap! Activate the bridge in time.";
          this.saveBestScore(s);
          s.mode = "gameOver";
          UIManager.showGameOver(s);
        }
        return;
      }

      Controls.updatePlayer(s, dt, level);

      // Move road and track distance
      const activeSpeed = s.player.speed + (s.boostTimer > 0 ? 150 : 0);
      s.roadOffset = (s.roadOffset + activeSpeed * dt) % 120;
      s.distance += activeSpeed * dt * 0.22;
      s.score += Math.floor(activeSpeed * dt * 0.08 * (s.boostTimer > 0 ? 1.5 : 1));

      if (s.boostTimer > 0) s.boostTimer = Math.max(0, s.boostTimer - dt);
      if (s.invulnTimer > 0) s.invulnTimer = Math.max(0, s.invulnTimer - dt);
      if (s.shakeTimer > 0) s.shakeTimer = Math.max(0, s.shakeTimer - dt);
      if (s.flashTimer > 0) s.flashTimer = Math.max(0, s.flashTimer - dt);

      // Smooth horizontal camera sway following player position
      const targetCamX = (GameInit.WIDTH / 2 - s.player.x) * 0.045;
      s.camX += (targetCamX - s.camX) * Math.min(1, dt * 6);

      // Ambient rear-tire road dust particles scaling with speed
      const speedRatio = Math.max(0, Math.min(1, (activeSpeed - s.player.minSpeed) / (s.player.maxSpeed - s.player.minSpeed)));
      if (Math.random() < 0.15 + speedRatio * 0.45) {
        const side = Math.random() < 0.5 ? -1 : 1;
        s.particles.push({
          x: s.player.x + side * (s.player.width * 0.42),
          y: s.player.y + s.player.height * 0.42,
          vx: (Math.random() - 0.5) * 28,
          vy: 75 + speedRatio * 110 + Math.random() * 40,
          size: 2.2 + Math.random() * (2.5 + speedRatio * 2),
          life: 0.24 + Math.random() * 0.14,
          maxLife: 0.38,
          color: s.boostTimer > 0 ? "rgba(46, 196, 182, 0.55)" : "rgba(210, 220, 232, 0.42)",
        });
      }

      // Spawn and update traffic & pickups
      LevelManager.updateSpawning(s, dt, level);
      this.updateEntities(s, dt, activeSpeed);

      // Check collisions
      Collision.checkAll(s);
      SoundManager.updateEngine(s.player.speed, s.mode === "playing" && !s.falling);

      // Level 2+ countdown timer
      if (s.timeLimit > 0) {
        s.timeRemaining = Math.max(0, s.timeRemaining - dt);
        if (s.timeRemaining <= 0) {
          s.loseReason = "Time's up! Cross the finish line before the timer runs out.";
          SoundManager.playCrash();
          this.saveBestScore(s);
          s.mode = "gameOver";
          UIManager.showGameOver(s);
          return;
        }
      }

      // Check level completion
      if (s.distance >= level.targetDistance) {
        s.distance = level.targetDistance;
        s.score += 300 * (s.levelIndex + 1);
        this.saveBestScore(s);
        s.mode = "levelClear";
        UIManager.showLevelClear(s);
      }

      UIManager.updateHUD(s);
    },

    updateEntities(s, dt, activeSpeed) {
      for (let i = s.enemies.length - 1; i >= 0; i--) {
        const e = s.enemies[i];
        e.y += (activeSpeed - e.speed) * dt;
        if (e.y > this.HEIGHT + 120 || e.y < -180) {
          s.enemies.splice(i, 1);
        }
      }

      for (let i = s.pickups.length - 1; i >= 0; i--) {
        const p = s.pickups[i];
        p.y += activeSpeed * 0.85 * dt;
        p.pulse += dt * 5;
        if (p.y > this.HEIGHT + 80) {
          s.pickups.splice(i, 1);
        }
      }

      // Update road barrier obstacles (Level 2+)
      for (let i = s.obstacles.length - 1; i >= 0; i--) {
        const o = s.obstacles[i];
        o.y += activeSpeed * 0.92 * dt;
        if (o.moving) {
          o.x = o.baseX + Math.sin(s.elapsed * o.moveSpeed + o.phase) * o.moveAmp;
        }
        if (o.y > this.HEIGHT + 90) {
          s.obstacles.splice(i, 1);
        }
      }

      for (let i = s.particles.length - 1; i >= 0; i--) {
        const pt = s.particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.life -= dt;
        if (pt.life <= 0) {
          s.particles.splice(i, 1);
        }
      }

      // Update track gaps & extending bridge animations
      for (let i = s.gaps.length - 1; i >= 0; i--) {
        const g = s.gaps[i];
        g.y += activeSpeed * dt;

        // Shifting trigger pad on Level 2+ for extra timing challenge
        if (g.shifting && !g.activated) {
          g.shiftPhase = (g.shiftPhase || 0) + dt * 2.2;
          g.triggerOffsetX = Math.sin(g.shiftPhase) * 75;
        } else {
          g.triggerOffsetX = 0;
        }

        // Auto-activate when driving over the glowing trigger pad
        if (!g.activated && !g.triggeredOnce) {
          const tx = Math.max(
            GameInit.ROAD_LEFT + 44,
            Math.min(GameInit.ROAD_RIGHT - 44, LevelManager.laneCenter(g.triggerLane) + (g.triggerOffsetX || 0))
          );
          const ty = g.y + g.height + 92;
          const p = s.player;
          if (Math.abs(p.x - tx) < 42 && Math.abs(p.y - ty) < 42) {
            this.activateGapBridge(g);
          }
        }

        // Smoothly animate the temporary bridge extending across the gap
        if (g.activated && g.bridgeProgress < 1) {
          g.bridgeProgress = Math.min(1, g.bridgeProgress + dt * 2.4);
        }

        // Award bonus once when crossing a fully deployed bridge
        if (g.activated && g.bridgeProgress >= 0.72 && !g.bonusAwarded && s.player.y < g.y + g.height * 0.5) {
          g.bonusAwarded = true;
          s.score += 120;
          if (s.levelIndex === 0 && s.tutorial) {
            s.tutorial.gapCrossed = true;
          }
          this.spawnPopup(s.player.x, s.player.y - 44, "+120 GAP!", "#2ec4b6");
          this.spawnBurst(s.player.x, s.player.y, "#2ec4b6", 12);
          SoundManager.playGapCrossed();
        }

        if (g.y > this.HEIGHT + 160) {
          s.gaps.splice(i, 1);
        }
      }

      // Update floating score popups
      for (let i = s.popups.length - 1; i >= 0; i--) {
        const pop = s.popups[i];
        pop.y -= 48 * dt;
        pop.life -= dt;
        if (pop.life <= 0) {
          s.popups.splice(i, 1);
        }
      }
    },

    spawnPopup(x, y, text, color = "#ffd166") {
      this.state.popups.push({
        x,
        y,
        text,
        color,
        life: 0.95,
        maxLife: 0.95,
      });
    },

    activateGapBridge(g) {
      if (!g || g.activated) return;
      g.activated = true;
      g.triggeredOnce = true;
      this.state.score += 75;
      this.spawnPopup(this.state.player.x, this.state.player.y - 52, "+75 BRIDGE!", "#ffd166");
      if (this.state.levelIndex === 0 && this.state.tutorial) {
        this.state.tutorial.bridgeActivated = true;
      }
      this.state.shakeTimer = Math.max(this.state.shakeTimer, 0.18);
      SoundManager.playBridgeExtend();
      this.spawnBurst(LevelManager.laneCenter(g.triggerLane), g.y + g.height * 0.5, "#2ec4b6", 16);
    },

    spawnBurst(x, y, color, count = 16) {
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const speed = 70 + Math.random() * 210;
        this.state.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 3 + Math.random() * 5,
          life: 0.35 + Math.random() * 0.35,
          maxLife: 0.7,
          color,
        });
      }
    },

    saveBestScore(s) {
      if (s.score > s.bestScore) {
        s.bestScore = s.score;
        localStorage.setItem(this.STORAGE_KEY, String(s.bestScore));
      }
    },

    loop(timestamp) {
      const dt = Math.min(0.05, (timestamp - this.lastTime) / 1000);
      this.lastTime = timestamp;

      this.update(dt);
      Renderer.render(this.ctx, this.state);

      this.rafId = requestAnimationFrame((ts) => this.loop(ts));
    },
  };

  /* ==========================================================================
     2. RENDERING
     Draws the colorful water environment, bridge girders, dark road, cars,
     pickups, and particle effects.
     ========================================================================== */
  const Renderer = {
    render(ctx, s) {
      const level = LevelManager.getCurrentLevel(s);
      const W = GameInit.WIDTH;
      const H = GameInit.HEIGHT;

      ctx.save();

      // Smooth camera sway + screen shake
      ctx.translate(s.camX || 0, 0);
      if (s.shakeTimer > 0) {
        const mag = s.shakeTimer * 22;
        ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
      }

      this.drawEnvironment(ctx, s, level, W, H);
      this.drawBridgeRoad(ctx, s, level, H);
      this.drawFinishLine(ctx, s, level);
      this.drawGaps(ctx, s, level);
      this.drawObstacles(ctx, s);
      this.drawPickups(ctx, s);
      this.drawEnemies(ctx, s);
      this.drawPlayer(ctx, s);
      this.drawParticles(ctx, s);
      this.drawPopups(ctx, s);
      this.drawSpeedLines(ctx, s, W, H);
      this.drawTutorialHint(ctx, s, W);

      if (s.flashTimer > 0) {
        ctx.fillStyle = `rgba(255, 59, 92, ${s.flashTimer * 0.45})`;
        ctx.fillRect(0, 0, W, H);
      }

      ctx.restore();
    },

    drawEnvironment(ctx, s, level, W, H) {
      // 1. Deep animated water gradient
      const waterGrad = ctx.createLinearGradient(0, 0, 0, H);
      waterGrad.addColorStop(0, level.theme.waterTop);
      waterGrad.addColorStop(1, level.theme.waterBottom);
      ctx.fillStyle = waterGrad;
      ctx.fillRect(0, 0, W, H);

      // Subtle water depth bands under the bridge
      ctx.fillStyle = "rgba(0, 18, 36, 0.16)";
      ctx.fillRect(110, 0, 680, H);

      // 2. Sparkling animated water ripples & caustics
      ctx.strokeStyle = level.theme.ripple;
      ctx.lineWidth = 2;
      for (let i = 0; i < 18; i++) {
        const ry = ((i * 48 + s.roadOffset * 0.55) % (H + 60)) - 30;
        const leftX = 76 + (i % 3) * 32 + Math.sin(s.elapsed * 1.4 + i) * 9;
        const rightX = GameInit.ROAD_RIGHT + 42 + (i % 3) * 36 + Math.cos(s.elapsed * 1.3 + i) * 9;

        ctx.beginPath();
        ctx.moveTo(leftX, ry);
        ctx.lineTo(leftX + 34, ry);
        ctx.moveTo(rightX, ry + 18);
        ctx.lineTo(rightX + 34, ry + 18);
        ctx.stroke();
      }

      // Floating channel buoys in the water
      for (let i = 0; i < 4; i++) {
        const by = ((i * 190 + s.roadOffset * 0.9) % (H + 100)) - 50;
        const bxLeft = 142 + (i % 2) * 18;
        const bxRight = GameInit.ROAD_RIGHT + 72 - (i % 2) * 16;
        [bxLeft, bxRight].forEach((bx) => {
          ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
          ctx.beginPath();
          ctx.arc(bx, by, 10 + Math.sin(s.elapsed * 3 + i) * 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = i % 2 === 0 ? "#ff5e3a" : "#ffd166";
          ctx.beginPath();
          ctx.arc(bx, by, 5, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      // 3. Surrounding terrain banks (left & right shorelines)
      // Shoreline foam
      ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
      ctx.fillRect(0, 0, 74, H);
      ctx.fillRect(W - 74, 0, 74, H);

      // Sandy beach / rock shelf
      ctx.fillStyle = level.theme.shore;
      ctx.fillRect(0, 0, 64, H);
      ctx.fillRect(W - 64, 0, 64, H);

      // Lush grassy embankment terrain
      ctx.fillStyle = "#1b4332";
      ctx.fillRect(0, 0, 46, H);
      ctx.fillRect(W - 46, 0, 46, H);
      ctx.fillStyle = "#2d6a4f";
      ctx.fillRect(0, 0, 34, H);
      ctx.fillRect(W - 34, 0, 34, H);

      // 4. Decorative scenery (trees, palms, rocks scrolling past)
      for (let i = 0; i < 8; i++) {
        const sy = ((i * 105 + s.roadOffset * 1.45) % (H + 120)) - 60;
        const sway = Math.sin(s.elapsed * 2 + i) * 2;
        this.drawSceneryCluster(ctx, 22 + (i % 2) * 14 + sway, sy, i % 3 === 0);
        this.drawSceneryCluster(ctx, W - 24 - (i % 2) * 14 - sway, sy + 42, i % 2 === 0);
      }

      // 5. Bridge drop shadow cast deep onto the water for vertical depth
      ctx.fillStyle = "rgba(3, 10, 22, 0.42)";
      ctx.fillRect(GameInit.ROAD_LEFT - 14, 0, GameInit.ROAD_RIGHT - GameInit.ROAD_LEFT + 52, H);

      // 6. Side platform piers with gaps along the bridge outer walls
      const segPeriod = 180;
      const offset = (s.roadOffset * 1.6) % segPeriod;
      for (let y = -segPeriod; y < H + segPeriod; y += segPeriod) {
        const py = y + offset;
        // Left & right raised concrete/steel maintenance platforms
        ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
        ctx.fillRect(GameInit.ROAD_LEFT - 56, py + 8, 36, 108);
        ctx.fillRect(GameInit.ROAD_RIGHT + 26, py + 8, 36, 108);

        ctx.fillStyle = "#415a77";
        ctx.fillRect(GameInit.ROAD_LEFT - 60, py, 36, 108);
        ctx.fillRect(GameInit.ROAD_RIGHT + 24, py, 36, 108);

        // Platform safety stripe trim (leaving visible water gaps between platforms)
        ctx.fillStyle = "#ffd166";
        ctx.fillRect(GameInit.ROAD_LEFT - 60, py, 5, 108);
        ctx.fillRect(GameInit.ROAD_RIGHT + 55, py, 5, 108);
        ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
        ctx.fillRect(GameInit.ROAD_LEFT - 50, py + 12, 18, 84);
        ctx.fillRect(GameInit.ROAD_RIGHT + 32, py + 12, 18, 84);
      }
    },

    drawSceneryCluster(ctx, x, y, isRock) {
      if (isRock) {
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        ctx.beginPath();
        ctx.ellipse(x + 3, y + 4, 13, 10, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#8d99ae";
        ctx.beginPath();
        ctx.ellipse(x, y, 12, 9, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#edf2f4";
        ctx.beginPath();
        ctx.ellipse(x - 3, y - 2, 5, 3, 0.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        ctx.beginPath();
        ctx.arc(x + 4, y + 5, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#40916c";
        ctx.beginPath();
        ctx.arc(x, y, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#52b788";
        ctx.beginPath();
        ctx.arc(x - 4, y - 4, 9, 0, Math.PI * 2);
        ctx.fill();
      }
    },

    drawBridgeRoad(ctx, s, level, H) {
      const roadX = GameInit.ROAD_LEFT;
      const roadW = GameInit.ROAD_RIGHT - GameInit.ROAD_LEFT;
      const laneW = roadW / GameInit.LANE_COUNT;

      // Steel bridge deck outer trim / girder frame
      ctx.fillStyle = level.theme.girder;
      ctx.fillRect(roadX - 24, 0, 24, H);
      ctx.fillRect(GameInit.ROAD_RIGHT, 0, 24, H);

      // Dark asphalt road surface
      ctx.fillStyle = "#1d222e";
      ctx.fillRect(roadX, 0, roadW, H);

      // Subtle alternating lane shading for depth and clarity
      ctx.fillStyle = "rgba(255, 255, 255, 0.025)";
      for (let i = 0; i < GameInit.LANE_COUNT; i++) {
        if (i % 2 === 0) {
          ctx.fillRect(roadX + i * laneW, 0, laneW, H);
        }
      }

      // Expansion joint seams & small gap shadow lines across the bridge deck
      const jointStep = 240;
      for (let y = -jointStep; y < H + jointStep; y += jointStep) {
        const jy = y + ((s.roadOffset * 2) % jointStep);
        ctx.fillStyle = "#0e1118";
        ctx.fillRect(roadX, jy, roadW, 6);
        ctx.fillStyle = "rgba(255, 255, 255, 0.09)";
        ctx.fillRect(roadX, jy + 6, roadW, 2);
      }

      // Subtle forward chevron markings on center lanes
      ctx.strokeStyle = "rgba(255, 209, 102, 0.12)";
      ctx.lineWidth = 4;
      for (let y = -200; y < H + 200; y += 220) {
        const cy = y + ((s.roadOffset * 1.8) % 220);
        const midX = roadX + roadW / 2;
        ctx.beginPath();
        ctx.moveTo(midX - 26, cy + 16);
        ctx.lineTo(midX, cy);
        ctx.lineTo(midX + 26, cy + 16);
        ctx.stroke();
      }

      // Crisp yellow shoulder lines
      ctx.fillStyle = "#ffd166";
      ctx.fillRect(roadX + 6, 0, 5, H);
      ctx.fillRect(GameInit.ROAD_RIGHT - 11, 0, 5, H);

      // Animated dashed lane dividers
      ctx.fillStyle = "rgba(245, 247, 250, 0.78)";
      for (let lane = 1; lane < GameInit.LANE_COUNT; lane++) {
        const lx = roadX + lane * laneW - 3;
        for (let y = -120; y < H + 120; y += 120) {
          ctx.fillRect(lx, y + s.roadOffset, 6, 56);
        }
      }

      // Red & white racing rumble curbs / concrete barriers
      const stripeH = 30;
      for (let y = -120; y < H + 120; y += stripeH) {
        const isAccent = Math.floor((y + 120) / stripeH) % 2 === 0;
        ctx.fillStyle = isAccent ? level.theme.railA : level.theme.railB;
        ctx.fillRect(roadX - 10, y + (s.roadOffset % (stripeH * 2)), 10, stripeH);
        ctx.fillRect(GameInit.ROAD_RIGHT, y + (s.roadOffset % (stripeH * 2)), 10, stripeH);
      }

      // Inner metallic guardrail line
      ctx.fillStyle = "rgba(220, 232, 245, 0.5)";
      ctx.fillRect(roadX - 13, 0, 3, H);
      ctx.fillRect(GameInit.ROAD_RIGHT + 10, 0, 3, H);

      // Overhead bridge truss pillars & warm lamps passing by
      for (let y = -160; y < H + 160; y += 240) {
        const py = y + ((s.roadOffset * 2) % 240);
        ctx.fillStyle = level.theme.pillar;
        ctx.fillRect(roadX - 30, py, 16, 28);
        ctx.fillRect(GameInit.ROAD_RIGHT + 14, py, 16, 28);

        // Glowing bridge lamp dot
        ctx.fillStyle = "#fff3b0";
        ctx.beginPath();
        ctx.arc(roadX - 22, py + 14, 4, 0, Math.PI * 2);
        ctx.arc(GameInit.ROAD_RIGHT + 22, py + 14, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    },

    drawCar(ctx, x, y, w, h, bodyColor, isPlayer = false) {
      ctx.save();
      ctx.translate(x, y);

      // Ground shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
      ctx.beginPath();
      ctx.roundRect(-w / 2 + 5, -h / 2 + 6, w, h, 10);
      ctx.fill();

      // Tires
      ctx.fillStyle = "#111318";
      ctx.fillRect(-w / 2 - 4, -h / 2 + 12, 6, 16);
      ctx.fillRect(w / 2 - 2, -h / 2 + 12, 6, 16);
      ctx.fillRect(-w / 2 - 4, h / 2 - 28, 6, 16);
      ctx.fillRect(w / 2 - 2, h / 2 - 28, 6, 16);

      // Car body
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, 11);
      ctx.fill();

      // Center racing stripe
      ctx.fillStyle = isPlayer ? "rgba(255, 255, 255, 0.85)" : "rgba(255, 255, 255, 0.25)";
      ctx.fillRect(-4, -h / 2 + 3, 8, h - 6);

      // Cabin & windshield
      ctx.fillStyle = "#182438";
      ctx.beginPath();
      ctx.roundRect(-w / 2 + 7, -h / 2 + 18, w - 14, h - 38, 6);
      ctx.fill();

      // Windshield highlight
      ctx.fillStyle = "#8ecae6";
      ctx.fillRect(-w / 2 + 9, -h / 2 + 21, w - 18, 12);

      // Headlights & taillights
      ctx.fillStyle = isPlayer ? "#fff3b0" : "#ffd166";
      ctx.fillRect(-w / 2 + 6, -h / 2 + 2, 9, 4);
      ctx.fillRect(w / 2 - 15, -h / 2 + 2, 9, 4);

      ctx.fillStyle = "#ff2e63";
      ctx.fillRect(-w / 2 + 6, h / 2 - 5, 9, 4);
      ctx.fillRect(w / 2 - 15, h / 2 - 5, 9, 4);

      ctx.restore();
    },

    drawPlayer(ctx, s) {
      const p = s.player;
      if (s.invulnTimer > 0 && Math.floor(s.invulnTimer * 14) % 2 === 0) {
        ctx.globalAlpha = 0.45;
      }

      const w = p.width;
      const h = p.height;
      const steerAngle = p.steerAngle || 0;
      const isBraking = !!Controls.keys["arrowdown"] || !!Controls.keys["s"];
      const isAccelerating = !!Controls.keys["arrowup"] || !!Controls.keys["w"];
      const speedRatio = Math.min(1, p.speed / p.maxSpeed);
      const vibY = s.mode === "playing" ? Math.sin(s.elapsed * (18 + speedRatio * 22)) * (0.6 + speedRatio * 1.1) : 0;

      ctx.save();
      ctx.translate(p.x, p.y + vibY);
      if (s.falling) {
        const shrink = Math.max(0.18, 1 - s.fallTimer * 0.85);
        ctx.scale(shrink, shrink);
        ctx.rotate(s.fallSpin);
        ctx.globalAlpha = Math.max(0, 1 - s.fallTimer * 1.05);
      } else {
        ctx.rotate(p.tilt);
      }

      // 1. Layered soft ground shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
      ctx.beginPath();
      ctx.roundRect(-w / 2 + 6, -h / 2 + 8, w, h, 12);
      ctx.fill();

      // 2. Headlight beams projecting forward onto the asphalt
      const beamAlpha = 0.22 + speedRatio * 0.14;
      const beamGrad = ctx.createLinearGradient(0, -h / 2, 0, -h / 2 - 72);
      beamGrad.addColorStop(0, `rgba(255, 243, 176, ${beamAlpha})`);
      beamGrad.addColorStop(1, "rgba(255, 243, 176, 0)");
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 6, -h / 2 + 2);
      ctx.lineTo(-w / 2 - 12, -h / 2 - 72);
      ctx.lineTo(-4, -h / 2 - 72);
      ctx.lineTo(-w / 2 + 16, -h / 2 + 2);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(w / 2 - 16, -h / 2 + 2);
      ctx.lineTo(4, -h / 2 - 72);
      ctx.lineTo(w / 2 + 12, -h / 2 - 72);
      ctx.lineTo(w / 2 - 6, -h / 2 + 2);
      ctx.closePath();
      ctx.fill();

      // 3. Realistic rotating/steering wheels with animated tread
      const treadOffset = (s.roadOffset * 0.6) % 6;
      const drawWheel = (wx, wy, turn) => {
        ctx.save();
        ctx.translate(wx, wy);
        ctx.rotate(turn);
        ctx.fillStyle = "#0e1015";
        ctx.beginPath();
        ctx.roundRect(-4.5, -10, 9, 20, 3);
        ctx.fill();
        ctx.fillStyle = "#2b303a";
        for (let ty = -8 + treadOffset; ty < 8; ty += 6) {
          ctx.fillRect(-3.5, ty, 7, 2);
        }
        ctx.strokeStyle = "#4b5563";
        ctx.lineWidth = 1;
        ctx.strokeRect(-4, -9.5, 8, 19);
        ctx.restore();
      };
      drawWheel(-w / 2 - 2, -h / 2 + 18, steerAngle);
      drawWheel(w / 2 + 2, -h / 2 + 18, steerAngle);
      drawWheel(-w / 2 - 2, h / 2 - 19, 0);
      drawWheel(w / 2 + 2, h / 2 - 19, 0);

      // 4. Exhaust flames (turbo boost or hard acceleration)
      if (s.boostTimer > 0 || isAccelerating) {
        const flameLen = s.boostTimer > 0 ? 22 + Math.random() * 14 : 9 + Math.random() * 7;
        const flameColor = s.boostTimer > 0 ? "#2ec4b6" : "#ffd166";
        [-10, 10].forEach((ex) => {
          ctx.fillStyle = flameColor;
          ctx.beginPath();
          ctx.moveTo(ex - 4, h / 2 - 1);
          ctx.lineTo(ex, h / 2 + flameLen);
          ctx.lineTo(ex + 4, h / 2 - 1);
          ctx.closePath();
          ctx.fill();
        });
      }

      // 5. Dual exhaust pipes
      ctx.fillStyle = "#9ca3af";
      ctx.fillRect(-13, h / 2 - 3, 6, 5);
      ctx.fillRect(7, h / 2 - 3, 6, 5);

      // 6. Aerodynamic car body with metallic gradient
      const bodyGrad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      const baseColor = s.boostTimer > 0 ? "#ff9f1c" : p.color;
      bodyGrad.addColorStop(0, "#b91c1c");
      bodyGrad.addColorStop(0.5, baseColor);
      bodyGrad.addColorStop(1, "#b91c1c");
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, 12);
      ctx.fill();

      // Side mirrors
      ctx.fillStyle = baseColor;
      ctx.fillRect(-w / 2 - 5, -h / 2 + 22, 6, 4);
      ctx.fillRect(w / 2 - 1, -h / 2 + 22, 6, 4);

      // Racing stripe
      ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
      ctx.fillRect(-4.5, -h / 2 + 2, 9, h - 4);
      ctx.fillStyle = "#ffd166";
      ctx.fillRect(-1, -h / 2 + 2, 2, h - 4);

      // Glossy hood highlight
      ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
      ctx.beginPath();
      ctx.roundRect(-w / 2 + 5, -h / 2 + 5, w - 10, 16, 6);
      ctx.fill();

      // Cabin, windshield, and rear glass
      ctx.fillStyle = "#111b2b";
      ctx.beginPath();
      ctx.roundRect(-w / 2 + 6, -h / 2 + 20, w - 12, h - 40, 7);
      ctx.fill();

      // Windshield reflection
      ctx.fillStyle = "#7dd3fc";
      ctx.globalAlpha *= 0.85;
      ctx.beginPath();
      ctx.roundRect(-w / 2 + 8, -h / 2 + 22, w - 16, 12, 4);
      ctx.fill();
      ctx.globalAlpha = s.invulnTimer > 0 && Math.floor(s.invulnTimer * 14) % 2 === 0 ? 0.45 : 1;

      // Rear spoiler
      ctx.fillStyle = "#1f2937";
      ctx.beginPath();
      ctx.roundRect(-w / 2 - 2, h / 2 - 12, w + 4, 6, 2);
      ctx.fill();
      ctx.fillStyle = "#ffd166";
      ctx.fillRect(-w / 2 - 2, h / 2 - 12, 4, 6);
      ctx.fillRect(w / 2 - 2, h / 2 - 12, 4, 6);

      // Headlights
      ctx.fillStyle = "#fff8d6";
      ctx.fillRect(-w / 2 + 6, -h / 2 + 1, 9, 4);
      ctx.fillRect(w / 2 - 15, -h / 2 + 1, 9, 4);

      // Taillights & glowing brake flares
      if (isBraking) {
        ctx.fillStyle = "rgba(255, 46, 99, 0.55)";
        ctx.beginPath();
        ctx.arc(-w / 2 + 10, h / 2 - 3, 11, 0, Math.PI * 2);
        ctx.arc(w / 2 - 10, h / 2 - 3, 11, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = isBraking ? "#ff6b81" : "#ff2e63";
      ctx.fillRect(-w / 2 + 6, h / 2 - 5, 10, 4);
      ctx.fillRect(w / 2 - 16, h / 2 - 5, 10, 4);

      ctx.restore();
      ctx.globalAlpha = 1;
    },

    drawFinishLine(ctx, s, level) {
      const remaining = level.targetDistance - s.distance;
      if (remaining > 180) return;

      const fy = s.player.y - remaining * 3.8;
      if (fy < -60 || fy > GameInit.HEIGHT + 60) return;

      const roadX = GameInit.ROAD_LEFT;
      const roadW = GameInit.ROAD_RIGHT - GameInit.ROAD_LEFT;
      const sq = 20;
      const rows = 2;

      for (let r = 0; r < rows; r++) {
        for (let x = 0; x < roadW; x += sq) {
          const isWhite = (Math.floor(x / sq) + r) % 2 === 0;
          ctx.fillStyle = isWhite ? "#f8fafc" : "#0f172a";
          ctx.fillRect(roadX + x, fy + r * sq, Math.min(sq, roadW - x), sq);
        }
      }

      ctx.fillStyle = "#ffd166";
      ctx.font = "900 13px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("FINISH", roadX + roadW / 2, fy - 10);
    },

    drawTutorialHint(ctx, s, W) {
      if (s.mode !== "playing" || s.levelIndex !== 0 || s.falling || !s.tutorial) return;

      const t = s.tutorial;
      let hint = "";
      let isAccent = false;

      const readyGap = s.gaps.find(
        (g) => !g.activated && g.y + g.height < s.player.y + 50 && g.y + g.height > s.player.y - 420
      );
      const activeGap = s.gaps.find(
        (g) => g.activated && !g.bonusAwarded && g.y + g.height < s.player.y + 80
      );

      if (!t.accelerated) {
        hint = "Press W / ↑ (or RIGHT) to accelerate";
      } else if (!t.bridgeActivated && readyGap) {
        hint = "Press SPACE to activate the bridge";
        isAccent = true;
      } else if (t.bridgeActivated && !t.gapCrossed && activeGap) {
        hint = "Cross the gap before the bridge disappears";
        isAccent = true;
      }

      if (!hint) return;
      ctx.save();
      ctx.fillStyle = "rgba(11, 20, 34, 0.86)";
      ctx.strokeStyle = isAccent ? "#ffd166" : "#2ec4b6";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 220, 86, 440, 36, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isAccent ? "#ffd166" : "#f5f7fa";
      ctx.font = "800 13px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(hint, W / 2, 104);
      ctx.restore();
    },

    drawGaps(ctx, s, level) {
      const roadX = GameInit.ROAD_LEFT;
      const roadW = GameInit.ROAD_RIGHT - GameInit.ROAD_LEFT;

      for (const g of s.gaps) {
        // Open water chasm cutting through the bridge deck
        const gapGrad = ctx.createLinearGradient(0, g.y, 0, g.y + g.height);
        gapGrad.addColorStop(0, "#05192e");
        gapGrad.addColorStop(0.5, level.theme.waterTop);
        gapGrad.addColorStop(1, "#05192e");
        ctx.fillStyle = gapGrad;
        ctx.fillRect(roadX, g.y, roadW, g.height);

        // Animated water streaks inside the gap
        ctx.strokeStyle = level.theme.ripple;
        ctx.lineWidth = 2;
        for (let r = 0; r < 4; r++) {
          const ry = g.y + 18 + r * 26;
          const rx = roadX + 40 + ((s.elapsed * 90 + r * 110) % (roadW - 120));
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx + 46, ry);
          ctx.stroke();
        }

        // Exposed broken deck edges with yellow/black hazard stripes
        const stripeW = 24;
        for (let sx = roadX; sx < GameInit.ROAD_RIGHT; sx += stripeW) {
          const isYellow = Math.floor((sx - roadX) / stripeW) % 2 === 0;
          ctx.fillStyle = isYellow ? "#ffd166" : "#111827";
          ctx.fillRect(sx, g.y - 8, Math.min(stripeW, GameInit.ROAD_RIGHT - sx), 8);
          ctx.fillRect(sx, g.y + g.height, Math.min(stripeW, GameInit.ROAD_RIGHT - sx), 8);
        }

        // Trigger pad placed ahead of the gap (shifts horizontally on Level 2+)
        const tx = Math.max(
          GameInit.ROAD_LEFT + 44,
          Math.min(GameInit.ROAD_RIGHT - 44, LevelManager.laneCenter(g.triggerLane) + (g.triggerOffsetX || 0))
        );
        const ty = g.y + g.height + 92;
        const pulse = 0.7 + Math.sin(s.elapsed * 8) * 0.3;

        ctx.save();
        ctx.fillStyle = g.activated ? "rgba(46, 196, 182, 0.35)" : `rgba(255, 209, 102, ${0.28 + pulse * 0.28})`;
        ctx.strokeStyle = g.activated ? "#2ec4b6" : "#ffd166";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(tx - 34, ty - 24, 68, 48, 10);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = g.activated ? "#e6fffa" : "#fff8dc";
        ctx.font = "900 10px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(g.activated ? "ACTIVE" : "BRIDGE", tx, ty - 6);
        ctx.font = "700 9px sans-serif";
        ctx.fillText(g.activated ? "✓" : "SPACE / DRIVE", tx, ty + 9);
        ctx.restore();

        // Animated temporary bridge extending across the gap
        if (g.bridgeProgress > 0) {
          const extW = roadW * g.bridgeProgress;
          const startX = g.fromLeft ? roadX : GameInit.ROAD_RIGHT - extW;

          // Bridge deck shadow
          ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
          ctx.fillRect(startX, g.y + 8, extW, g.height - 6);

          // Glowing steel temporary deck
          ctx.fillStyle = "#2b3a4a";
          ctx.fillRect(startX, g.y + 2, extW, g.height - 4);

          // Metal plank ribs
          ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
          for (let px = startX + 12; px < startX + extW - 6; px += 22) {
            ctx.fillRect(px, g.y + 6, 6, g.height - 12);
          }

          // Neon teal side rails
          ctx.fillStyle = "#2ec4b6";
          ctx.fillRect(startX, g.y + 2, extW, 6);
          ctx.fillRect(startX, g.y + g.height - 8, extW, 6);

          // Glowing leading edge while extending
          if (g.bridgeProgress < 1) {
            const leadX = g.fromLeft ? startX + extW - 4 : startX;
            ctx.fillStyle = "#ffd166";
            ctx.fillRect(leadX, g.y + 2, 6, g.height - 4);
          }
        }
      }
    },

    drawObstacles(ctx, s) {
      for (const o of s.obstacles) {
        ctx.save();
        ctx.translate(o.x, o.y);

        // Shadow
        ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
        ctx.fillRect(-o.width / 2 + 4, -o.height / 2 + 5, o.width, o.height);

        // Concrete barrier body
        ctx.fillStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.roundRect(-o.width / 2, -o.height / 2, o.width, o.height, 6);
        ctx.fill();

        // Orange/black hazard stripes
        ctx.fillStyle = o.moving ? "#ff5e3a" : "#f59e0b";
        for (let sx = -o.width / 2 + 6; sx < o.width / 2 - 4; sx += 18) {
          ctx.fillRect(sx, -o.height / 2 + 4, 10, o.height - 8);
        }

        // Moving indicator LEDs
        if (o.moving) {
          ctx.fillStyle = "#ffd166";
          ctx.beginPath();
          ctx.arc(-o.width / 2 + 8, 0, 3, 0, Math.PI * 2);
          ctx.arc(o.width / 2 - 8, 0, 3, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }
    },

    drawEnemies(ctx, s) {
      for (const e of s.enemies) {
        this.drawCar(ctx, e.x, e.y, e.width, e.height, e.color, false);
      }
    },

    drawPickups(ctx, s) {
      for (const p of s.pickups) {
        const scale = 1 + Math.sin(p.pulse) * 0.1;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(scale, scale);

        if (p.type === "boost") {
          ctx.fillStyle = "#2ec4b6";
          ctx.beginPath();
          ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 3;
          ctx.stroke();

          ctx.fillStyle = "#ffd166";
          ctx.beginPath();
          ctx.moveTo(2, -10);
          ctx.lineTo(-7, 2);
          ctx.lineTo(0, 2);
          ctx.lineTo(-3, 10);
          ctx.lineTo(7, -2);
          ctx.lineTo(0, -2);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillStyle = "#ffd166";
          ctx.beginPath();
          ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#fff8dc";
          ctx.lineWidth = 3;
          ctx.stroke();

          ctx.fillStyle = "#b5651d";
          ctx.font = "900 15px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("★", 0, 1);
        }

        ctx.restore();
      }
    },

    drawParticles(ctx, s) {
      for (const pt of s.particles) {
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },

    drawPopups(ctx, s) {
      for (const pop of s.popups) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
        ctx.font = "900 15px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.strokeStyle = "rgba(0, 0, 0, 0.7)";
        ctx.lineWidth = 4;
        ctx.strokeText(pop.text, pop.x, pop.y);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
        ctx.restore();
      }
    },

    drawSpeedLines(ctx, s, W, H) {
      if (s.mode !== "playing" || s.falling) return;
      const activeSpeed = s.player.speed + (s.boostTimer > 0 ? 150 : 0);
      const intensity = Math.max(0, Math.min(1, (activeSpeed - 320) / 280));
      if (intensity <= 0.05) return;

      ctx.save();
      ctx.strokeStyle = s.boostTimer > 0
        ? `rgba(46, 196, 182, ${0.22 + intensity * 0.3})`
        : `rgba(255, 255, 255, ${0.12 + intensity * 0.22})`;
      ctx.lineWidth = s.boostTimer > 0 ? 2.5 : 1.5;

      const count = 10;
      for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        const x = side < 0 ? 45 + ((i * 37) % 140) : W - 45 - ((i * 41) % 140);
        const len = 45 + intensity * 65;
        const y = ((s.elapsed * (650 + intensity * 450) + i * 117) % (H + len)) - len;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + len);
        ctx.stroke();
      }
      ctx.restore();
    },
  };

  /* ==========================================================================
     3. PLAYER CONTROLS & CORE RACING PHYSICS
     Acceleration, max speed, braking, rolling friction, steering sensitivity,
     and smooth vehicle handling.
     ========================================================================== */
  const Controls = {
    keys: {},
    physics: {
      accelRate: 310,
      brakeRate: 440,
      coastFriction: 115,
      steerSensitivity: 1.0,
      baseSteerSpeed: 375,
      steerAccel: 2200,
      lateralFriction: 0.0008,
    },

    init() {
      window.addEventListener("keydown", (e) => {
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) {
          e.preventDefault();
        }
        const k = e.key.toLowerCase();
        this.keys[k] = true;

        if (k === "p" || k === "escape") {
          GameInit.togglePause();
        } else if ((k === " " || k === "e") && GameInit.state && GameInit.state.mode === "playing") {
          const p = GameInit.state.player;
          const nearbyGap = GameInit.state.gaps.find(
            (g) => !g.activated && g.y + g.height < p.y + 40 && g.y + g.height > p.y - 360
          );
          if (nearbyGap) {
            GameInit.activateGapBridge(nearbyGap);
          }
        }
      });

      window.addEventListener("keyup", (e) => {
        this.keys[e.key.toLowerCase()] = false;
      });
    },

    updatePlayer(s, dt, level) {
      const p = s.player;
      const cfg = this.physics;
      const moveLeft = this.keys["arrowleft"] || this.keys["a"];
      const moveRight = this.keys["arrowright"] || this.keys["d"];
      const accel = this.keys["arrowup"] || this.keys["w"];
      const brake = this.keys["arrowdown"] || this.keys["s"];

      // Longitudinal physics: acceleration, braking, and natural rolling friction
      if (s.levelIndex === 0 && s.tutorial && !s.tutorial.accelerated && (accel || moveRight || moveLeft)) {
        s.tutorial.accelerated = true;
      }
      const levelMaxSpeed = Math.min(p.maxSpeed, level.baseSpeed + 220);
      if (accel) {
        p.speed = Math.min(levelMaxSpeed, p.speed + cfg.accelRate * dt);
      } else if (brake) {
        p.speed = Math.max(p.minSpeed, p.speed - cfg.brakeRate * dt);
      } else {
        // Apply smooth rolling friction toward level cruise floor
        const targetCruise = Math.max(p.minSpeed, level.baseSpeed * 0.92);
        if (p.speed > targetCruise) {
          p.speed = Math.max(targetCruise, p.speed - cfg.coastFriction * dt);
        } else {
          p.speed = Math.min(targetCruise, p.speed + cfg.coastFriction * 0.85 * dt);
        }
      }

      // Speed-sensitive steering (agile at low/mid speed, stable at top speed)
      const speedRatio = Math.max(0, Math.min(1, (p.speed - p.minSpeed) / (p.maxSpeed - p.minSpeed)));
      const effectiveSteerSpeed = cfg.baseSteerSpeed * cfg.steerSensitivity * (0.9 + (1 - speedRatio * 0.25) * 0.2);

      const steerDir = (moveRight ? 1 : 0) - (moveLeft ? 1 : 0);
      if (steerDir !== 0) {
        p.vx += steerDir * cfg.steerAccel * dt;
        p.vx = Math.max(-effectiveSteerSpeed, Math.min(effectiveSteerSpeed, p.vx));
      } else {
        // Crisp lateral tire friction when returning to straight line
        p.vx *= Math.pow(cfg.lateralFriction, dt);
        if (Math.abs(p.vx) < 2) p.vx = 0;
      }

      p.x += p.vx * dt;
      const targetTilt = (p.vx / effectiveSteerSpeed) * 0.14;
      p.tilt += (targetTilt - p.tilt) * Math.min(1, dt * 14);
      const targetSteerAngle = steerDir !== 0 ? steerDir * 0.28 : p.tilt * 1.4;
      p.steerAngle += (targetSteerAngle - (p.steerAngle || 0)) * Math.min(1, dt * 16);

      // Clamp to bridge road boundaries
      const minX = GameInit.ROAD_LEFT + p.width / 2 + 10;
      const maxX = GameInit.ROAD_RIGHT - p.width / 2 - 10;
      if (p.x < minX) {
        p.x = minX;
        p.vx = 0;
      } else if (p.x > maxX) {
        p.x = maxX;
        p.vx = 0;
      }

      // Subtle tire smoke particles when steering hard at speed
      if (Math.abs(p.vx) > 210 && Math.random() < 0.38) {
        s.particles.push({
          x: p.x + (p.vx > 0 ? -p.width * 0.38 : p.width * 0.38),
          y: p.y + p.height * 0.35,
          vx: -p.vx * 0.12 + (Math.random() - 0.5) * 20,
          vy: 45 + Math.random() * 35,
          size: 3 + Math.random() * 3.5,
          life: 0.22,
          maxLife: 0.22,
          color: "rgba(220, 228, 240, 0.55)",
        });
      }
    },
  };

  /* ==========================================================================
     4. COLLISION DETECTION
     AABB checks for traffic cars and circle-rect checks for pickups.
     ========================================================================== */
  const Collision = {
    rectsOverlap(a, b) {
      return (
        Math.abs(a.x - b.x) < (a.width + b.width) * 0.44 &&
        Math.abs(a.y - b.y) < (a.height + b.height) * 0.44
      );
    },

    circleHitsRect(circle, rect) {
      const dx = Math.abs(circle.x - rect.x);
      const dy = Math.abs(circle.y - rect.y);
      return dx < rect.width * 0.5 + circle.radius && dy < rect.height * 0.5 + circle.radius;
    },

    checkAll(s) {
      const p = s.player;

      // Traffic collisions
      if (s.invulnTimer <= 0) {
        for (let i = s.enemies.length - 1; i >= 0; i--) {
          const e = s.enemies[i];
          if (this.rectsOverlap(p, e)) {
            s.enemies.splice(i, 1);
            s.lives -= 1;
            s.invulnTimer = 1.6;
            s.shakeTimer = 0.35;
            s.flashTimer = 0.5;
            s.player.speed = Math.max(s.player.minSpeed, s.player.speed * 0.65);
            GameInit.spawnBurst(p.x, p.y - 10, "#ff5e3a", 22);
            SoundManager.playCrash();

            if (s.lives <= 0) {
              s.loseReason = "Fatal collision! Dodge oncoming traffic and road barriers.";
              GameInit.saveBestScore(s);
              s.mode = "gameOver";
              UIManager.showGameOver(s);
              return;
            }
            break;
          }
        }
      }

      // Accurate gap & temporary bridge collision detection
      if (!s.falling) {
        const roadX = GameInit.ROAD_LEFT;
        const roadW = GameInit.ROAD_RIGHT - GameInit.ROAD_LEFT;
        const carTop = p.y - p.height * 0.36;
        const carBottom = p.y + p.height * 0.36;

        for (const g of s.gaps) {
          const inGapY = carBottom > g.y + 8 && carTop < g.y + g.height - 8;
          if (!inGapY) continue;

          // Check whether the temporary bridge actually spans beneath the car's center X
          const extW = roadW * g.bridgeProgress;
          const startX = g.fromLeft ? roadX : GameInit.ROAD_RIGHT - extW;
          const endX = startX + extW;
          const onActiveBridge =
            g.bridgeProgress > 0 &&
            p.x - p.width * 0.25 >= startX &&
            p.x + p.width * 0.25 <= endX;

          if (!onActiveBridge) {
            s.falling = true;
            s.fallTimer = 0;
            s.fallSpin = p.tilt;
            s.shakeTimer = 0.5;
            s.flashTimer = 0.6;
            GameInit.spawnBurst(p.x, p.y, "#38bdf8", 28);
            SoundManager.playCrash();
            return;
          }
        }
      }

      // Road barrier obstacle collisions (Level 2+)
      if (s.invulnTimer <= 0 && !s.falling) {
        for (let i = s.obstacles.length - 1; i >= 0; i--) {
          const o = s.obstacles[i];
          if (this.rectsOverlap(p, o)) {
            s.obstacles.splice(i, 1);
            s.lives -= 1;
            s.invulnTimer = 1.6;
            s.shakeTimer = 0.35;
            s.flashTimer = 0.5;
            s.player.speed = Math.max(s.player.minSpeed, s.player.speed * 0.65);
            GameInit.spawnBurst(o.x, o.y, "#f59e0b", 18);
            SoundManager.playCrash();

            if (s.lives <= 0) {
              s.loseReason = "Fatal collision! Dodge oncoming traffic and road barriers.";
              GameInit.saveBestScore(s);
              s.mode = "gameOver";
              UIManager.showGameOver(s);
              return;
            }
            break;
          }
        }
      }

      // Pickup collisions
      for (let i = s.pickups.length - 1; i >= 0; i--) {
        const item = s.pickups[i];
        if (this.circleHitsRect(item, p)) {
          s.pickups.splice(i, 1);
          if (item.type === "boost") {
            s.boostTimer = 3.2;
            s.score += 100;
            GameInit.spawnBurst(item.x, item.y, "#2ec4b6", 14);
            SoundManager.playPickup(true);
          } else {
            s.score += 150;
            GameInit.spawnBurst(item.x, item.y, "#ffd166", 14);
            SoundManager.playPickup(false);
          }
        }
      }
    },
  };

  /* ==========================================================================
     5. LEVEL MANAGEMENT
     Bridge themes, progressive difficulty curves, and traffic spawning.
     ========================================================================== */
  const LevelManager = {
    enemyColors: ["#3a86ff", "#06d6a0", "#ffbe0b", "#8338ec", "#fb5607"],

    levels: [
      {
        name: "SUNSET SPAN",
        targetDistance: 900,
        baseSpeed: 240,
        spawnInterval: 1.9,
        theme: {
          waterTop: "#0d7377",
          waterBottom: "#14919b",
          ripple: "rgba(255, 243, 176, 0.35)",
          shore: "#f4a261",
          girder: "#e76f51",
          railA: "#ff5e3a",
          railB: "#fff8f0",
          pillar: "#b53c25",
        },
      },
      {
        name: "EMERALD ARCH",
        targetDistance: 1200,
        baseSpeed: 340,
        spawnInterval: 0.85,
        timeLimit: 45,
        theme: {
          waterTop: "#136f63",
          waterBottom: "#22a699",
          ripple: "rgba(202, 240, 248, 0.38)",
          shore: "#70e000",
          girder: "#2b9348",
          railA: "#ffd166",
          railB: "#ffffff",
          pillar: "#1b4332",
        },
      },
      {
        name: "CORAL HARBOR",
        targetDistance: 1500,
        baseSpeed: 400,
        spawnInterval: 0.72,
        timeLimit: 48,
        theme: {
          waterTop: "#1d3557",
          waterBottom: "#457b9d",
          ripple: "rgba(255, 183, 197, 0.36)",
          shore: "#ff6b6b",
          girder: "#d62828",
          railA: "#2ec4b6",
          railB: "#fefae0",
          pillar: "#7f1d1d",
        },
      },
    ],

    getCurrentLevel(s) {
      return this.levels[s.levelIndex % this.levels.length];
    },

    getNextLevel(s) {
      return this.levels[(s.levelIndex + 1) % this.levels.length];
    },

    applyLevel(s, index) {
      s.levelIndex = index;
      s.distance = 0;
      s.enemies = [];
      s.pickups = [];
      s.obstacles = [];
      s.obstacleTimer = index === 0 ? 999 : 2.6;
      s.gaps = [];
      s.gapTimer = index === 0 ? 4.2 : 3.4;
      s.particles = [];
      s.popups = [];
      s.spawnTimer = 0.6;
      s.pickupTimer = 2.0;
      s.boostTimer = 0;
      s.invulnTimer = 0;
      s.shakeTimer = 0;
      s.flashTimer = 0;
      s.camX = 0;
      s.falling = false;
      s.fallTimer = 0;
      s.fallSpin = 0;
      s.loseReason = "";
      const level = this.getCurrentLevel(s);
      s.timeLimit = level.timeLimit || 0;
      s.timeRemaining = s.timeLimit;
      s.player.x = GameInit.WIDTH / 2;
      s.player.vx = 0;
      s.player.tilt = 0;
      s.player.steerAngle = 0;
      s.player.speed = level.baseSpeed;
    },

    laneCenter(laneIndex) {
      const roadW = GameInit.ROAD_RIGHT - GameInit.ROAD_LEFT;
      const laneW = roadW / GameInit.LANE_COUNT;
      return GameInit.ROAD_LEFT + laneW * laneIndex + laneW / 2;
    },

    updateSpawning(s, dt, level) {
      s.spawnTimer -= dt;
      if (s.spawnTimer <= 0) {
        const lane = Math.floor(Math.random() * GameInit.LANE_COUNT);
        const x = this.laneCenter(lane);
        const tooClose = s.enemies.some((e) => Math.abs(e.x - x) < 40 && e.y < 140);
        if (!tooClose) {
          s.enemies.push({
            x,
            y: -90,
            width: 44,
            height: 76,
            speed: 120 + Math.random() * 85,
            color: this.enemyColors[Math.floor(Math.random() * this.enemyColors.length)],
          });
        }
        s.spawnTimer = level.spawnInterval * (0.75 + Math.random() * 0.5);
      }

      s.pickupTimer -= dt;
      if (s.pickupTimer <= 0) {
        const lane = Math.floor(Math.random() * GameInit.LANE_COUNT);
        s.pickups.push({
          x: this.laneCenter(lane),
          y: -40,
          radius: 17,
          type: Math.random() < 0.55 ? "boost" : "star",
          pulse: 0,
        });
        s.pickupTimer = 3.2 + Math.random() * 2.4;
      }

      // Periodically spawn road barrier obstacles on Level 2+
      if (s.levelIndex >= 1) {
        s.obstacleTimer -= dt;
        if (s.obstacleTimer <= 0) {
          const lane = Math.floor(Math.random() * GameInit.LANE_COUNT);
          const x = this.laneCenter(lane);
          const isMoving = Math.random() < 0.45;
          s.obstacles.push({
            x,
            baseX: x,
            y: -60,
            width: isMoving ? 74 : 64,
            height: 24,
            moving: isMoving,
            moveSpeed: 2.0 + s.levelIndex * 0.4,
            moveAmp: 46,
            phase: Math.random() * Math.PI * 2,
          });
          s.obstacleTimer = Math.max(2.2, 4.2 - s.levelIndex * 0.8) + Math.random() * 1.4;
        }
      }

      // Periodically spawn open-water track gaps with bridge triggers
      s.gapTimer -= dt;
      if (s.gapTimer <= 0 && s.gaps.length === 0) {
        const triggerLane = Math.floor(Math.random() * GameInit.LANE_COUNT);
        s.gaps.push({
          y: -210,
          height: 118,
          triggerLane,
          fromLeft: triggerLane < GameInit.LANE_COUNT / 2,
          shifting: s.levelIndex >= 1,
          shiftPhase: Math.random() * Math.PI * 2,
          triggerOffsetX: 0,
          activated: false,
          triggeredOnce: false,
          bonusAwarded: false,
          bridgeProgress: 0,
        });
        s.gapTimer = Math.max(4.6, 8.2 - s.levelIndex * 1.5);
      }
    },
  };

  /* ==========================================================================
     6. SOUND MANAGER (Web Audio API)
     Lightweight arcade sound effects with mute toggle persistence.
     ========================================================================== */
  const SoundManager = {
    enabled: localStorage.getItem("bridge_racer_sound") !== "off",
    volume: Number(localStorage.getItem("bridge_racer_volume") ?? 70) / 100,
    ctx: null,
    engineOsc: null,
    engineGain: null,
    musicTimer: null,
    musicStep: 0,

    ensureContext() {
      if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume();
      }
    },

    setVolume(pct) {
      this.volume = Math.max(0, Math.min(1, pct / 100));
      localStorage.setItem("bridge_racer_volume", String(Math.round(this.volume * 100)));
      if (this.engineGain && this.ctx) {
        this.engineGain.gain.setTargetAtTime(this.enabled ? 0.03 * this.volume : 0, this.ctx.currentTime, 0.05);
      }
    },

    toggle() {
      this.enabled = !this.enabled;
      localStorage.setItem("bridge_racer_sound", this.enabled ? "on" : "off");
      if (this.enabled) {
        this.playClick();
      } else {
        this.stopEngine();
        this.stopMusic();
      }
      return this.enabled;
    },

    tone(freq, duration, type = "triangle", gainVal = 0.08) {
      if (!this.enabled || this.volume <= 0) return;
      this.ensureContext();
      if (!this.ctx) return;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
      gain.gain.setValueAtTime(gainVal * this.volume, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + duration);
    },

    updateEngine(speed, active) {
      if (!active || !this.enabled || this.volume <= 0) {
        this.stopEngine();
        this.stopMusic();
        return;
      }
      this.ensureContext();
      if (!this.ctx) return;

      if (!this.engineOsc) {
        this.engineOsc = this.ctx.createOscillator();
        this.engineGain = this.ctx.createGain();
        this.engineOsc.type = "sawtooth";
        this.engineGain.gain.value = 0.025 * this.volume;
        this.engineOsc.connect(this.engineGain);
        this.engineGain.connect(this.ctx.destination);
        this.engineOsc.start();
      }
      const freq = 58 + (speed / 540) * 115;
      this.engineOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.06);
      this.engineGain.gain.setTargetAtTime(0.025 * this.volume, this.ctx.currentTime, 0.06);

      if (!this.musicTimer) {
        const bass = [110, 110, 130.8, 146.8, 110, 110, 164.8, 146.8];
        this.musicTimer = setInterval(() => {
          if (!this.enabled || GameInit.state.mode !== "playing") return;
          const note = bass[this.musicStep % bass.length];
          this.tone(note, 0.16, "triangle", 0.032);
          this.musicStep++;
        }, 230);
      }
    },

    stopEngine() {
      if (this.engineOsc) {
        try { this.engineOsc.stop(); } catch (_) {}
        this.engineOsc.disconnect();
        this.engineOsc = null;
        this.engineGain = null;
      }
    },

    stopMusic() {
      if (this.musicTimer) {
        clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
    },

    playClick() {
      this.tone(520, 0.07, "triangle", 0.08);
    },

    playPickup(isBoost) {
      this.tone(isBoost ? 640 : 780, 0.12, "sine", 0.09);
      setTimeout(() => this.tone(isBoost ? 920 : 1040, 0.12, "sine", 0.08), 55);
    },

    playGapCrossed() {
      this.tone(660, 0.1, "sine", 0.08);
      setTimeout(() => this.tone(880, 0.16, "triangle", 0.09), 70);
    },

    playCrash() {
      this.tone(130, 0.22, "sawtooth", 0.12);
    },

    playBridgeExtend() {
      this.tone(360, 0.12, "square", 0.06);
      setTimeout(() => this.tone(540, 0.14, "triangle", 0.08), 80);
      setTimeout(() => this.tone(720, 0.18, "sine", 0.08), 160);
    },

    playVictory() {
      this.tone(523.2, 0.12, "triangle", 0.09);
      setTimeout(() => this.tone(659.2, 0.12, "triangle", 0.09), 110);
      setTimeout(() => this.tone(783.9, 0.28, "triangle", 0.1), 220);
    },

    playGameOver() {
      this.tone(240, 0.18, "sawtooth", 0.09);
      setTimeout(() => this.tone(185, 0.22, "sawtooth", 0.09), 150);
      setTimeout(() => this.tone(130, 0.35, "sawtooth", 0.1), 320);
    },
  };

  /* ==========================================================================
     7. UI MANAGEMENT
     Screen transitions, HUD updates, and button event bindings.
     ========================================================================== */
  const UIManager = {
    els: {},

    init() {
      this.els = {
        hud: document.getElementById("hud"),
        bridgeActionBtn: document.getElementById("bridgeActionBtn"),
        bridgeActionLabel: document.getElementById("bridgeActionLabel"),
        startScreen: document.getElementById("startScreen"),
        levelSelectScreen: document.getElementById("levelSelectScreen"),
        instructionsScreen: document.getElementById("instructionsScreen"),
        pauseScreen: document.getElementById("pauseScreen"),
        levelClearScreen: document.getElementById("levelClearScreen"),
        gameOverScreen: document.getElementById("gameOverScreen"),

        soundToggleBtn: document.getElementById("soundToggleBtn"),
        soundIcon: document.getElementById("soundIcon"),
        soundLabel: document.getElementById("soundLabel"),

        hudScore: document.getElementById("hudScore"),
        hudTime: document.getElementById("hudTime"),
        hudLevel: document.getElementById("hudLevel"),
        hudLevelName: document.getElementById("hudLevelName"),
        hudDistance: document.getElementById("hudDistance"),
        hudBridgeCard: document.getElementById("hudBridgeCard"),
        hudBridgeStatus: document.getElementById("hudBridgeStatus"),
        hudSpeed: document.getElementById("hudSpeed"),
        hudLives: document.getElementById("hudLives"),
        progressFill: document.getElementById("progressFill"),

        startBestScore: document.getElementById("startBestScore"),
        levelClearTitle: document.getElementById("levelClearTitle"),
        levelClearSubtitle: document.getElementById("levelClearSubtitle"),
        clearScore: document.getElementById("clearScore"),
        nextLevelName: document.getElementById("nextLevelName"),
        gameOverBadge: document.getElementById("gameOverBadge"),
        gameOverReason: document.getElementById("gameOverReason"),
        finalScore: document.getElementById("finalScore"),
        finalBestScore: document.getElementById("finalBestScore"),
        finalLevel: document.getElementById("finalLevel"),
      };

      this.syncSoundButton();

      document.getElementById("startBtn").addEventListener("click", () => GameInit.startNewGame(0));
      document.getElementById("levelSelectBtn").addEventListener("click", () => {
        SoundManager.playClick();
        this.showScreen("levelSelect");
      });
      document.getElementById("instructionsBtn").addEventListener("click", () => {
        SoundManager.playClick();
        this.showScreen("instructions");
      });
      document.getElementById("levelBackBtn").addEventListener("click", () => {
        SoundManager.playClick();
        this.showScreen("start");
      });
      document.getElementById("instructionsBackBtn").addEventListener("click", () => {
        SoundManager.playClick();
        this.showScreen("start");
      });
      this.els.soundToggleBtn.addEventListener("click", () => {
        SoundManager.toggle();
        this.syncSoundButton();
      });
      const volSlider = document.getElementById("volumeSlider");
      if (volSlider) {
        volSlider.value = String(Math.round(SoundManager.volume * 100));
        volSlider.addEventListener("input", () => {
          SoundManager.setVolume(Number(volSlider.value));
        });
      }

      document.querySelectorAll(".level-card").forEach((card) => {
        card.addEventListener("click", () => {
          const idx = Number(card.getAttribute("data-level") || 0);
          GameInit.startNewGame(idx);
        });
      });

      document.getElementById("pauseBtn").addEventListener("click", () => GameInit.togglePause());
      this.els.bridgeActionBtn.addEventListener("click", () => {
        if (GameInit.state.mode !== "playing") return;
        const p = GameInit.state.player;
        const nearbyGap = GameInit.state.gaps.find(
          (g) => !g.activated && g.y + g.height < p.y + 50 && g.y + g.height > p.y - 400
        );
        if (nearbyGap) {
          GameInit.activateGapBridge(nearbyGap);
        }
      });
      document.getElementById("resumeBtn").addEventListener("click", () => GameInit.togglePause());
      document.getElementById("restartFromPauseBtn").addEventListener("click", () => GameInit.startNewGame(GameInit.state.levelIndex));
      document.getElementById("nextLevelBtn").addEventListener("click", () => GameInit.advanceLevel());
      document.getElementById("retryBtn").addEventListener("click", () => GameInit.startNewGame(GameInit.state.levelIndex));
      ["menuFromPauseBtn", "menuFromClearBtn", "menuFromOverBtn"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener("click", () => {
            SoundManager.playClick();
            SoundManager.stopEngine();
            SoundManager.stopMusic();
            GameInit.state.mode = "start";
            this.showScreen("start");
          });
        }
      });
    },

    syncSoundButton() {
      const on = SoundManager.enabled;
      this.els.soundToggleBtn.classList.toggle("muted", !on);
      this.els.soundToggleBtn.setAttribute("aria-pressed", String(on));
      this.els.soundIcon.textContent = on ? "🔊" : "🔇";
      this.els.soundLabel.textContent = on ? "SOUND ON" : "SOUND OFF";
    },

    showScreen(name) {
      this.els.hud.hidden = name !== "playing" && name !== "paused";
      this.els.bridgeActionBtn.hidden = name !== "playing";
      this.els.startScreen.hidden = name !== "start";
      this.els.levelSelectScreen.hidden = name !== "levelSelect";
      this.els.instructionsScreen.hidden = name !== "instructions";
      this.els.pauseScreen.hidden = name !== "paused";
      this.els.levelClearScreen.hidden = name !== "levelClear";
      this.els.gameOverScreen.hidden = name !== "gameOver";
    },

    updateHUD(s) {
      const level = LevelManager.getCurrentLevel(s);
      const pct = Math.min(100, (s.distance / level.targetDistance) * 100);
      const displaySpeed = Math.round((s.player.speed + (s.boostTimer > 0 ? 150 : 0)) * 0.34);

      this.els.hudScore.textContent = s.score.toLocaleString();
      if (this.els.hudTime) {
        const card = this.els.hudTime.parentElement;
        const label = card ? card.querySelector(".hud-label") : null;
        if (s.timeLimit > 0) {
          const secsLeft = Math.ceil(s.timeRemaining);
          const mins = String(Math.floor(secsLeft / 60)).padStart(2, "0");
          const secs = String(secsLeft % 60).padStart(2, "0");
          this.els.hudTime.textContent = `${mins}:${secs}`;
          if (label) label.textContent = "⏳ LEFT";
          if (card) card.classList.toggle("timer-warning", s.timeRemaining <= 10);
        } else {
          const totalSec = Math.floor(s.elapsed);
          const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
          const secs = String(totalSec % 60).padStart(2, "0");
          this.els.hudTime.textContent = `${mins}:${secs}`;
          if (label) label.textContent = "⏱ TIME";
          if (card) card.classList.remove("timer-warning");
        }
      }
      this.els.hudLevel.textContent = String(s.levelIndex + 1);
      this.els.hudLevelName.textContent = level.name;
      this.els.hudDistance.textContent = `${Math.floor(s.distance)} / ${level.targetDistance}m`;
      this.els.hudSpeed.textContent = String(displaySpeed);
      this.els.hudLives.textContent = "♥".repeat(Math.max(0, s.lives)) || "—";
      this.els.progressFill.style.width = `${pct}%`;
      this.els.startBestScore.textContent = s.bestScore.toLocaleString();

      // Sync HUD bridge activation indicator card & on-screen action button
      const p = s.player;
      const activeGap = s.gaps.find((g) => g.activated && g.y < p.y + 80);
      const readyGap = s.gaps.find(
        (g) => !g.activated && g.y + g.height < p.y + 50 && g.y + g.height > p.y - 400
      );

      if (this.els.hudBridgeCard && this.els.hudBridgeStatus) {
        this.els.hudBridgeCard.classList.remove("ready", "active", "unavailable");
        if (readyGap) {
          this.els.hudBridgeCard.classList.add("ready");
          this.els.hudBridgeStatus.textContent = "READY!";
        } else if (activeGap) {
          this.els.hudBridgeCard.classList.add("active");
          const remainSec = Math.max(0, (p.y - activeGap.y) / Math.max(120, p.speed));
          this.els.hudBridgeStatus.textContent =
            activeGap.bridgeProgress < 1 ? "EXTEND" : `${remainSec.toFixed(1)}s`;
        } else {
          this.els.hudBridgeCard.classList.add("unavailable");
          this.els.hudBridgeStatus.textContent = "WAIT";
        }
      }

        this.els.bridgeActionBtn.classList.remove("ready", "active");
        if (readyGap) {
          this.els.bridgeActionBtn.classList.add("ready");
          this.els.bridgeActionLabel.textContent = "ACTIVATE BRIDGE!";
        } else if (activeGap) {
          this.els.bridgeActionBtn.classList.add("active");
          this.els.bridgeActionLabel.textContent =
            activeGap.bridgeProgress < 1 ? "DEPLOYING..." : "BRIDGE ACTIVE ✓";
        } else {
          this.els.bridgeActionLabel.textContent = "BRIDGE";
        }
      }
    },

    showLevelClear(s) {
      const next = LevelManager.getNextLevel(s);
      const bonus = 300 * (s.levelIndex + 1);
      this.els.levelClearTitle.textContent = `LEVEL ${s.levelIndex + 1} CLEAR!`;
      if (this.els.levelClearSubtitle) {
        this.els.levelClearSubtitle.textContent = `Awesome driving! You earned a +${bonus} level completion bonus.`;
      }
      this.els.clearScore.textContent = s.score.toLocaleString();
      this.els.nextLevelName.textContent = next.name;
      SoundManager.stopEngine();
      SoundManager.playVictory();
      this.showScreen("levelClear");
    },

    showGameOver(s) {
      SoundManager.stopEngine();
      SoundManager.playGameOver();
      if (this.els.gameOverBadge) {
        if (s.loseReason.startsWith("Time's up")) {
          this.els.gameOverBadge.textContent = "TIME EXPIRED";
        } else if (s.loseReason.startsWith("You fell")) {
          this.els.gameOverBadge.textContent = "FELL IN GAP";
        } else {
          this.els.gameOverBadge.textContent = "CRASHED OUT";
        }
      }
      if (this.els.gameOverReason) {
        this.els.gameOverReason.textContent = s.loseReason || "You ran out of lives on the bridge.";
      }
      this.els.finalScore.textContent = s.score.toLocaleString();
      this.els.finalBestScore.textContent = s.bestScore.toLocaleString();
      this.els.finalLevel.textContent = String(s.levelIndex + 1);
      this.showScreen("gameOver");
    },
  };

  window.addEventListener("DOMContentLoaded", () => GameInit.init());
})();
