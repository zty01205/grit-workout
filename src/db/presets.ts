import { db } from './database';
import type { Exercise, Routine } from '../types';

const WARMUP_A_PUSH = `【护具】俄挺前倾与伪俄挺全程用俄挺支架（裸腕即可，支架底垫防滑垫）

【模块 A：上肢日热身 · 12 分钟（全程裸腕）】
1. 升温与松胸（2 分钟）：开合跳 60s + 筋膜球轻滚锁骨外下方胸小肌每侧 30s
2. 手腕五步（3.5 分钟）：跪姿锁肘（零关节刺痛）——指尖朝前前压 12 → 朝外侧移 12 → 朝膝后坐 10 → 手背贴地轻握拳 10 → 指根顶起掌根 15
3. 肩关节激活（3 分钟）：轻壶铃绕肩 2×每向 8 次 + 靠墙天使/弹力带外旋 15 次 + 肩胛俯卧撑 12 次
4. 肘部肌腱充血（1.5 分钟）：极轻弯举 20 次 + 臂屈伸 20 次 + 屈肘小臂旋前旋后每侧 12 次
5. 专项爬坡（2 分钟）：15s 靠墙倒立 + 50% 幅度支架俄挺前倾 8s + 5 个慢速俯卧撑`;

const WARMUP_A_PULL = `【护具】全程不戴绑带护腕；假握只用白贴+镁粉，优先吊环

【模块 A：上肢日热身 · 12 分钟（全程裸腕）】
1. 升温与松胸（2 分钟）：开合跳 60s + 胸小肌滚球每侧 30s
2. 手腕五步（3.5 分钟）：跪姿锁肘——前压 12 → 侧移 12 → 后坐 10 → 手背握拳 10 → 顶掌根 15
3. 肩关节激活（3 分钟）：轻壶铃绕肩 2×每向 8 次 + 靠墙天使 15 + 肩胛俯卧撑 12 + 单杠直臂沉肩 12 次
4. 肘部肌腱充血（1.5 分钟）：轻弯举 20 + 臂屈伸 20 + 小臂旋前旋后每侧 12
5. 专项爬坡（2 分钟）：4 个轻松正/对握引体 + 5 秒支架屈膝支撑`;

const WARMUP_B_SAT = `【护具】倒立与下肢全程不戴绑带护腕

【模块 B：分段热身】
• 倒立前（7 分钟）：模块 A 第 1、2 步 + 轻壶铃绕肩与靠墙天使 → 直接练倒立
• 下肢前（5 分钟）：跪姿顶膝压踝（每侧 15 次）→ 世界最伟大拉伸（每侧 5 次）→ 轻壶铃高脚杯蹲底晃动 30s → 空手髋铰链 10 次 + 自重分腿蹲每侧 8 次`;

export async function loadPersonalSchedulePreset(): Promise<void> {
  const now = Date.now();
  const exercises: Exercise[] = [
    // 周一 推类 A
    {
      id: 'ex_wall_hs',
      name: '面墙靠墙倒立',
      defaultMode: 'hold',
      trackLoad: false,
      defaultRestSec: 90,
      holdTimerMode: 'countdown',
      holdPrepSec: 8,
      cue: '目标 3×30–40s · 腹部贴墙、夹臀绷脚尖、用力推地顶肩，不塌腰',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_planche_lean',
      name: '支架俄挺前倾支撑',
      defaultMode: 'hold',
      trackLoad: false,
      defaultRestSec: 180,
      holdTimerMode: 'countdown',
      holdPrepSec: 3,
      cue: '目标 3–4×10–15s · 支架平行或微外八 15°，拳背与小臂成直线；锁肘、肘窝朝前、顶圆上背、夹臀，只撑极限 65%',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_pppu',
      name: '支架伪俄挺俯卧撑',
      defaultMode: 'reps',
      trackLoad: false,
      defaultRestSec: 150,
      cue: '目标 4×6–8 次 · 支架在肚脐高度，全程重心前倾不后撤，顶点锁肘顶圆上背停 1 秒，留 1–2 次余力',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_hollow_rock',
      name: '平板撑收腹摆体',
      defaultMode: 'hold',
      trackLoad: false,
      defaultRestSec: 60,
      holdTimerMode: 'countdown',
      holdPrepSec: 3,
      cue: '目标 3×30s · 下背死死压实地面不留缝隙，双腿伸直抬离地面 20cm',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_band_facepull',
      name: '弹力带面拉 / 水平拉带',
      defaultMode: 'reps',
      trackLoad: true,
      defaultRestSec: 60,
      cue: '目标 3×15 次 · 沉肩向眉心拉带并外旋手掌，顶峰夹紧肩胛停 1 秒',
      createdAt: now,
      lastUsedAt: now
    },
    // 周二 拉类 A
    {
      id: 'ex_lsit',
      name: '支架 L-sit 支撑',
      defaultMode: 'hold',
      trackLoad: false,
      defaultRestSec: 120,
      holdTimerMode: 'countdown',
      holdPrepSec: 3,
      cue: '目标 4×10–15s · 中立握保护手腕；锁肘下压沉肩，双腿绷直抬平（可单腿交替或团身）',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_tuck_fl',
      name: '团身前水平静态',
      defaultMode: 'hold',
      trackLoad: false,
      defaultRestSec: 180,
      holdTimerMode: 'countdown',
      holdPrepSec: 5,
      cue: '目标 3–4×10–12s · 手肘绝对锁死，背阔肌直臂下压使背部与地面平行，不屈肘不掉臀',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_weighted_pullup',
      name: '负重引体向上',
      defaultMode: 'reps',
      trackLoad: true,
      defaultRestSec: 180,
      cue: '目标 4×5–8 次 · 对握/吊环/正握（绝不用假握），周二周五同重量，严格留 1–2 次余力',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_fg_static',
      name: '假握阶梯重建（静力篇）',
      defaultMode: 'hold',
      trackLoad: false,
      defaultRestSec: 120,
      holdTimerMode: 'countdown',
      holdPrepSec: 5,
      cue: '目标 3×15–25s · 手腕无痛后启动，缠白贴抹镁粉，杠斜压小鱼际肉垫；从第 2 阶斜身悬垂起步',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_leg_raise',
      name: '直腿悬垂举腿',
      defaultMode: 'reps',
      trackLoad: false,
      defaultRestSec: 90,
      cue: '目标 3×8–10 次 · 禁止摆荡，双腿伸直举至脚背碰杠，下放耗时 2 秒',
      createdAt: now,
      lastUsedAt: now
    },
    // 周四 推类 B
    {
      id: 'ex_hs_kickup',
      name: '空地倒立踢起尝试',
      defaultMode: 'time_block',
      trackLoad: false,
      defaultRestSec: 0,
      defaultBlockSec: 600,
      cue: '10 分钟随练随休 · 裸腕，追求踢起轻柔、手指抓地微调，不硬撑至力竭',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_pike_pushup',
      name: '垫高派克俯卧撑',
      defaultMode: 'reps',
      trackLoad: false,
      defaultRestSec: 150,
      cue: '目标 3×5–6 次 · 双脚垫凳呈倒 V，头顶落向双手前方 15–20cm，手肘内收 45°',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_kb_press',
      name: '单臂壶铃军推（每侧）',
      defaultMode: 'reps',
      trackLoad: true,
      defaultRestSec: 150,
      cue: '目标 4×每侧 6–8 次 · 大重量组可戴护腕（练完立刻解开）；左手先做右手对齐，顶点顶肩',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_archer_pushup',
      name: '退阶射手俯卧撑（每侧）',
      defaultMode: 'reps',
      trackLoad: false,
      defaultRestSec: 120,
      cue: '目标 3×每侧 6–8 次 · 上斜射手或高低手；左手先做右手严格对齐，主手肘斜向后 45°',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_band_ext_rot',
      name: '弹力带肩外旋 / 面拉',
      defaultMode: 'reps',
      trackLoad: true,
      defaultRestSec: 60,
      cue: '目标 3×15 次 · 大臂贴肋屈肘 90° 向外拉开，强化肩袖稳定',
      createdAt: now,
      lastUsedAt: now
    },
    // 周五 拉类 B
    {
      id: 'ex_lsit_adv',
      name: '进阶 L-sit（低支架 / 地面）',
      defaultMode: 'hold',
      trackLoad: false,
      defaultRestSec: 120,
      holdTimerMode: 'countdown',
      holdPrepSec: 3,
      cue: '目标 4×10–15s · 专注沉肩下压与下腹压缩发力',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_fg_dynamic',
      name: '假握动态 / 双力臂专项',
      defaultMode: 'reps',
      trackLoad: false,
      defaultRestSec: 150,
      cue: '当前阶段（第 3 阶）：低吊环/低杠斜身假握澳式划船 3×8 次；通关第 6 阶后替换为单一慢速双力臂专项',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_tuck_fl_row',
      name: '团身前水平划船（弹性项）',
      defaultMode: 'reps',
      trackLoad: false,
      defaultRestSec: 150,
      cue: '目标 2–3×6–8 次 · 若当天背部酸痛或肘部发紧，直接不勾选跳过（不会改动周五计划）',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_tendon_prehab',
      name: '腕肘肌腱预康复',
      defaultMode: 'reps',
      trackLoad: true,
      defaultRestSec: 60,
      cue: '坐姿反手掌心朝上腕弯举 3×15（3 秒慢放）+ 极轻重量 3 秒慢放肱二头肌离心弯举 2×15',
      createdAt: now,
      lastUsedAt: now
    },
    // 周六 自由倒立 + 壶铃下肢 + 压缩力
    {
      id: 'ex_free_hs',
      name: '自由倒立平衡专项',
      defaultMode: 'time_block',
      trackLoad: false,
      defaultRestSec: 0,
      defaultBlockSec: 900,
      cue: '15 分钟随练随休 · 3 分钟侧翻安全下法 + 交替背墙脚跟拉离、面墙脚尖拉离（各 4×3），全程裸腕',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_kb_front_squat',
      name: '壶铃前蹲',
      defaultMode: 'reps',
      trackLoad: true,
      defaultRestSec: 150,
      cue: '目标 3–4×6–8 次 · 架位胸前、脊柱中立深蹲到底，站起夹臀锁紧',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_pistol_bulgarian',
      name: '配重手枪蹲 / 保加利亚蹲（每侧）',
      defaultMode: 'reps',
      trackLoad: true,
      defaultRestSec: 120,
      cue: '目标 3–4×每侧 6–8 次 · 弱侧腿先做；可前 2 组轻壶铃手枪蹲（脚跟垫高 2cm）+ 后 2 组保加利亚蹲',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_kb_swing',
      name: '壶铃摇摆',
      defaultMode: 'reps',
      trackLoad: true,
      defaultRestSec: 90,
      cue: '目标 3–4×15 次 · 爆发屈髋后推、顶点夹臀锁死核心；手腕肩膀完全轻松时可换 2 组翻站借力推',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_compression',
      name: '坐姿核心压缩力',
      defaultMode: 'reps',
      trackLoad: false,
      defaultRestSec: 90,
      cue: '目标 3×10 次 · 双腿伸直并拢，手撑大腿中段至膝盖两侧地面，锁膝抬腿停 1 秒',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_stretch_sat',
      name: '三大专项静态拉伸',
      defaultMode: 'time_block',
      trackLoad: false,
      defaultRestSec: 0,
      defaultBlockSec: 600,
      cue: '8–10 分钟 · 坐姿体前屈 2×60s（L-sit）+ 扶凳压肩开胸 2×60s（倒立）+ 跪姿静态压踝每侧 60s（手枪蹲）',
      createdAt: now,
      lastUsedAt: now
    },
    // 常用拓展：壶铃复合长循环 + 跑步 + 跑步机爬坡
    {
      id: 'ex_kb_complex',
      name: '壶铃复合长循环',
      defaultMode: 'complex',
      trackLoad: true,
      defaultRestSec: 90,
      defaultRecipe: ['Swing ×10', '翻站 ×5', '挺举 ×5'],
      cue: '一轮不放手连做，每做完一整轮点一次勾选进休息倒计时',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_running',
      name: '户外跑步',
      defaultMode: 'cardio',
      trackLoad: false,
      defaultRestSec: 0,
      cue: '记录时长与距离，自动计算配速',
      createdAt: now,
      lastUsedAt: now
    },
    {
      id: 'ex_incline_walk',
      name: '跑步机爬坡',
      defaultMode: 'cardio',
      trackLoad: false,
      defaultRestSec: 0,
      cue: '记录时长、坡度与速度（如：坡度 12% · 速度 5.5）',
      createdAt: now,
      lastUsedAt: now
    }
  ];

  const byId = Object.fromEntries(exercises.map((e) => [e.id, e]));
  const item = (
    id: string,
    exId: string,
    targetSets: number,
    overrideRest?: number,
    initialValue?: string,
    initialLoad?: string
  ) => {
    const ex = byId[exId];
    return {
      id,
      exerciseId: ex.id,
      exerciseName: ex.name,
      mode: ex.defaultMode,
      trackLoad: ex.trackLoad,
      targetSets,
      restSec: overrideRest ?? ex.defaultRestSec,
      initialValue,
      initialLoad,
      blockTargetSec: ex.defaultBlockSec,
      recipe: ex.defaultRecipe,
      cue: ex.cue
    };
  };

  const routines: Routine[] = [
    {
      id: 'rt_mon',
      name: '周一 · 推类 A',
      memo: WARMUP_A_PUSH,
      order: 1,
      createdAt: now,
      items: [
        item('ri_m1', 'ex_wall_hs', 3, 90, '35'),
        item('ri_m2', 'ex_planche_lean', 3, 180, '12'),
        item('ri_m3', 'ex_pppu', 4, 150, '6'),
        item('ri_m4', 'ex_hollow_rock', 3, 60, '30'),
        item('ri_m5', 'ex_band_facepull', 3, 60, '15')
      ]
    },
    {
      id: 'rt_tue',
      name: '周二 · 拉类 A',
      memo: WARMUP_A_PULL,
      order: 2,
      createdAt: now,
      items: [
        item('ri_t1', 'ex_lsit', 4, 120, '12'),
        item('ri_t2', 'ex_tuck_fl', 3, 180, '10'),
        item('ri_t3', 'ex_weighted_pullup', 4, 180, '6'),
        item('ri_t4', 'ex_fg_static', 3, 120, '20'),
        item('ri_t5', 'ex_leg_raise', 3, 90, '8')
      ]
    },
    {
      id: 'rt_thu',
      name: '周四 · 推类 B',
      memo: '【护具】仅大重量壶铃军推可缠绑带护腕（练完立刻解开）；倒立裸腕\n\n' + WARMUP_A_PUSH.split('\n\n')[1],
      order: 3,
      createdAt: now,
      items: [
        item('ri_th1', 'ex_hs_kickup', 1, 0),
        item('ri_th2', 'ex_pike_pushup', 3, 150, '5'),
        item('ri_th3', 'ex_kb_press', 4, 150, '6'),
        item('ri_th4', 'ex_archer_pushup', 3, 120, '6'),
        item('ri_th5', 'ex_band_ext_rot', 3, 60, '15')
      ]
    },
    {
      id: 'rt_fri',
      name: '周五 · 拉类 B',
      memo: '【护具】全程不戴绑带护腕；末尾固定做腕肘离心预康复；团身前水平划船为弹性项，肘紧可不勾选跳过\n\n' + WARMUP_A_PULL.split('\n\n')[1],
      order: 4,
      createdAt: now,
      items: [
        item('ri_f1', 'ex_lsit_adv', 4, 120, '12'),
        item('ri_f2', 'ex_weighted_pullup', 4, 180, '6'),
        item('ri_f3', 'ex_fg_dynamic', 3, 150, '8'),
        item('ri_f4', 'ex_tuck_fl_row', 2, 150, '6'),
        item('ri_f5', 'ex_tendon_prehab', 3, 60, '15')
      ]
    },
    {
      id: 'rt_sat',
      name: '周六 · 倒立 + 壶铃下肢',
      memo: WARMUP_B_SAT,
      order: 5,
      createdAt: now,
      items: [
        item('ri_s1', 'ex_free_hs', 1, 0),
        item('ri_s2', 'ex_kb_front_squat', 3, 150, '6'),
        item('ri_s3', 'ex_pistol_bulgarian', 3, 120, '6'),
        item('ri_s4', 'ex_kb_swing', 3, 90, '15'),
        item('ri_s5', 'ex_compression', 3, 90, '10'),
        item('ri_s6', 'ex_stretch_sat', 1, 0)
      ]
    }
  ];

  await db.transaction('rw', db.exercises, db.routines, async () => {
    await db.exercises.bulkPut(exercises);
    await db.routines.bulkPut(routines);
  });
}
