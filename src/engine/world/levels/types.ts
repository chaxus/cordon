/**
 * Authorable level definition — mission layer (spawns, objectives, cine),
 * not the procedural set-dressing builders in props/.
 */

export type Vec3Tuple = readonly [number, number, number];
export type Vec2Tuple = readonly [number, number];

export type LevelRelayDef = {
  id: string;
  zone: string;
  /** World position for objective + relay mesh place(). */
  pos: Vec3Tuple;
  /** Yaw (radians) for place(). */
  yaw: number;
  /** Placement seed for procedural mesh variation. */
  seed: number;
  /** 放哪个零件（要有 userData.setState：'live' / 'cutting' / 'cut'）。不写是中继 'relay_node'。 */
  prop?: string;
};

/**
 * 交互点都完成之后、撤离之前的一段守点：站在 pos 周围 radius 米内累计 seconds 秒（离开会慢慢退回），
 * 期间敌人分波压上来。gate 是守点时在充能的大门（零件 'rail_gate'），守满后打开。
 */
export type LevelHoldDef = {
  pos: Vec3Tuple;
  radius: number;
  seconds: number;
  gate: { at: Vec2Tuple; yaw: number };
};

/**
 * 终局的信号桅杆（零件 'signal_mast'）：交互点都完成后护板打开，三颗核心各 coreHp 血，
 * 探照灯扫到玩家就从桅杆附近叫来探照机；核心全打掉后桅杆倒下，escapeSeconds 秒内要到撤离点。
 */
export type LevelMastDef = {
  at: Vec2Tuple;
  yaw: number;
  coreHp: number;
  escapeSeconds: number;
};

export type LevelSpawnDef = {
  /** 'ground' (lurcher) or 'air' (spotter). */
  type: 'ground' | 'air';
  zone: string;
  pos: Vec3Tuple;
};

export type LevelZoneDef = {
  name: string;
  min: Vec2Tuple;
  max: Vec2Tuple;
};

export type LevelCineNode = {
  pos: number[];
  look: number[];
};

/** Timing / interaction knobs scoped to this map (overrides HUD defaults). */
export type LevelMissionDef = {
  introSeconds?: number;
  retryIntroSeconds?: number;
  interactRange?: number;
  interactFacing?: number;
  cutSeconds?: number;
  spawnFar?: number;
  boardSeconds?: number;
  boardMinAlive?: number;
  titleSpeed?: number;
  titleFov?: number;
};

/**
 * 地形：可走范围（xz），陆地与海的分界（x ≤ quayX 是陆地，以外是海），地面和海面的高度，
 * 以及寻路网格覆盖的矩形（比可走范围略大；网格边缘和码头外一律不可走）。
 */
export type LevelTerrainDef = {
  min: Vec2Tuple;
  max: Vec2Tuple;
  quayX: number;
  groundY: number;
  seaY: number;
  nav: { min: Vec2Tuple; max: Vec2Tuple };
};

/** 零件的构建参数（props 构建函数的 opts：seed、color、doors…）。 */
export type DistrictPieceOpts = Readonly<Record<string, string | number | boolean>>;

/** 片区里的一个零件，由 world/districts.ts 用 props 的摆放工具放到场景里。坐标 at 是 xz，y 是底面高度。 */
export type DistrictPiece =
  | {
      kind: 'place';
      name: string;
      at: Vec2Tuple;
      yaw?: number;
      y?: number;
      opts?: DistrictPieceOpts;
      /** 当围栏柱登记：之后的围栏经过这里不再立自己的柱子（门柱用，要排在围栏前面）。 */
      post?: boolean;
    }
  | {
      kind: 'stack';
      at: Vec2Tuple;
      /** 从下往上：[尺寸 20 / 40 英尺, 颜色, 选项]。 */
      items: ReadonlyArray<readonly [20 | 40, string, DistrictPieceOpts?]>;
      yaw?: number;
      /** 上层箱子的错位幅度（0 = 码得整齐）。 */
      jitter?: number;
    }
  | { kind: 'stairs'; at: Vec2Tuple; yaw?: number; y?: number; seed?: number }
  | { kind: 'catwalk'; at: Vec2Tuple; yaw?: number; y?: number; seed?: number }
  | { kind: 'fence'; from: Vec2Tuple; to: Vec2Tuple; seed: number }
  /**
   * 一盏点光（暖色，同库棚的顶灯）。渲染器最多用 16 盏（gpu/scene-draw.ts MAX_POINT_LIGHTS），
   * 按场景遍历顺序取前 16 盏，加灯前先数一下。
   */
  | { kind: 'light'; at: Vec2Tuple; y: number; intensity?: number; distance?: number }
  /**
   * 地面上的一条油漆线（沿 x 或沿 z），dash > 0 时画成虚线：每段 dash 长、间隔 dash。
   * Berth 4 堆场的标线画在地面贴图里（world/berth4-ground.ts），只覆盖 x −40..30、z −30..30，别处的片区用这个。
   */
  | {
      kind: 'line';
      from: Vec2Tuple;
      to: Vec2Tuple;
      width: number;
      color: 'yellow' | 'white';
      dash?: number;
    }
  /** 一根钢立柱（撑走道之类），只有外观，没有碰撞体。 */
  | { kind: 'post'; at: Vec2Tuple; height: number }
  | LevelBuildingDef;

/** 墙上的一个开口：side 是哪面墙，at 是开口中心沿墙方向相对墙中点的偏移，宽 width，从 y0 到 y1。 */
export type BuildingOpening = {
  side: 'n' | 's' | 'e' | 'w';
  at: number;
  width: number;
  y0: number;
  y1: number;
};

/**
 * 能走进去的建筑：矩形外墙（下段混凝土、上段压型钢板，同库棚），开门窗，盖屋顶。
 * storeys > 1 时每层 STOREY_HEIGHT 高，楼板留出楼梯口，楼梯在两条并排的通道里逐层交替。
 * 里面会算作室内（雨、积水、混响按室内处理）。
 */
export type LevelBuildingDef = {
  kind: 'building';
  at: Vec2Tuple;
  /** 外墙尺寸 [x 向, z 向]。 */
  size: Vec2Tuple;
  /** 单层建筑的层高；多层时忽略，用 storeys × STOREY_HEIGHT。 */
  height?: number;
  storeys?: number;
  openings: readonly BuildingOpening[];
};

/** 片区：一块用零件数据拼出来的区域。 */
export type LevelDistrictDef = {
  id: string;
  pieces: readonly DistrictPiece[];
};

/**
 * 关卡自己的光照（比如傍晚、夜里）。不写的项用默认：core/prelude 的 sunConfig、skyPalette，
 * render/index.ts 的环境光和视图模型补光，后期的曝光。颜色是线性 RGB。
 */
export type LevelLightingDef = {
  sunDir?: Vec3Tuple;
  sunColor?: Vec3Tuple;
  sunIntensity?: number;
  zenith?: Vec3Tuple;
  horizon?: Vec3Tuple;
  horizonAway?: Vec3Tuple;
  fog?: Vec3Tuple;
  envIntensity?: number;
  viewFill?: number;
  exposure?: number;
  /** 天空里落日暖色的倍数（默认 1）：傍晚、阴天的关卡调低，免得天边总是一片橙。 */
  skyWarmth?: number;
  /** 晴空部分的色调倍数（默认 [1, 1, 1]）。 */
  skyTint?: Vec3Tuple;
};

export type LevelDef = {
  id: string;
  /**
   * 片区之外的底子。'berth4'：码头岸线加一座库棚（world/berth4-shed*.ts），地面画堆场的标线、积水坑和车辙
   * （world/berth4-ground.ts，按 levels/berth4-yard.ts 的数据生成）；
   * 'quay'：只有各关卡共用的码头岸线（路缘、登船梯、护舷、系缆桩、吊机轨道），其余全靠片区；
   * 'riverbank'：同一条岸线当河岸用，不放码头的东西（登船梯、缆桩、护舷、吊机轨道，背景里的吊机、货轮、接应船、港口天际线），
   * 远景换成内陆工业区（world/inland-backdrop.ts）。
   */
  base: 'berth4' | 'quay' | 'riverbank';
  /** Display / debug name. */
  title: string;
  terrain: LevelTerrainDef;
  playerStart: { pos: Vec3Tuple; yaw: number };
  /** 交互点（中继、门禁卡…），顺序不限，至少一个。 */
  relays: readonly LevelRelayDef[];
  hold?: LevelHoldDef;
  mast?: LevelMastDef;
  extraction: { pos: Vec3Tuple; radius: number };
  enemySpawns: readonly LevelSpawnDef[];
  zones: readonly LevelZoneDef[];
  cinematicPath: readonly LevelCineNode[];
  coverPoints: readonly Vec3Tuple[];
  vantage: {
    stairsFoot: Vec3Tuple;
    roof: Vec3Tuple;
  };
  /** 每局中继随机挪动的幅度（m）；不写用 run-variations 的默认值。中继在屋里的关卡设 0，免得推进墙里。 */
  relayJitterM?: number;
  /** 每局摆几个弹药箱和医疗包，从 coverPoints 里挑位置（systems/pickups.ts）；不写用默认数量。 */
  pickups?: { ammo: number; med: number };
  /** 按数据摆放的片区。 */
  districts?: readonly LevelDistrictDef[];
  lighting?: LevelLightingDef;
  /** Optional mission timing; merged over HUD defaults at runtime. */
  mission?: LevelMissionDef;
};
