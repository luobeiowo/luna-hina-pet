import type { StickerGroup, StickerItem } from '../types/companion';

export interface StickerGroupTab {
  id: StickerGroup | 'user_interact';
  label: string;
}

export const STICKER_GROUP_TABS: StickerGroupTab[] = [
  { id: 'all', label: '全部' },
  { id: 'hina', label: 'Hina' },
  { id: 'luna', label: 'Luna' },
  { id: 'hina_luna', label: '双人' },
  { id: 'user_interact', label: '主人互动' },
  { id: 'trio', label: '三人组' },
];

/**
 * Lightweight Chinese -> Pinyin/initials lookup dictionary covering all 72 sticker
 * labels & common chat search terms (zero heavy dependency!).
 */
const PINYIN_HINTS: Record<string, string[]> = {
  H01: ['zaoan', 'za', 'zaoshanghao', 'qichuang', 'morning', 'mao'],
  H02: ['aowu', 'aw', 'maimeng', 'kaixin', 'cat'],
  H03: ['haoye', 'hy', 'qingzhu', 'sahua', 'chenggong', 'yay'],
  H04: ['tietie', 'tt', 'baobao', 'qinqin', 'xihuan', 'hug'],
  H05: ['zaine', 'zn', 'tantou', 'zaixian', 'shoudao', 'here'],
  H06: ['benmiaolihaiba', 'lihai', 'lh', 'deyi', 'kuawo', 'wancheng', 'done'],
  H07: ['ding', 'jianshi', 'shencha', 'kanxin', 'xiaoxi', 'stare'],
  H08: ['ha', 'yihuo', 'wenhao', 'shenme', 'huh'],
  H09: ['zhamaole', 'zm', 'shengqi', 'bengkui', 'angry'],
  H10: ['jichoule', 'jc', 'xiaobenben', 'shengqi', 'grudge'],
  H11: ['landelini', 'aojiao', 'zhuantou', 'heng', 'hmph'],
  H12: ['jiaogeiwo', 'jgw', 'kaigong', 'zixin', 'gotit'],
  H13: ['cpushaole', 'shaole', 'maoyan', 'sikao', 'yunxingzhong', 'guozai', 'burn'],
  H14: ['haibushui', 'hbs', 'aoye', 'cuishui', 'sleep'],
  H15: ['kunkun', 'kk', 'dahaqian', 'leile', 'moyu', 'sleepy'],
  H16: ['wananla', 'wanan', 'wa', 'shuijiao', 'xiaban', 'goodnight'],
  L01: ['hengheng', 'hh', 'deyi', 'zixin', 'long'],
  L02: ['heng', 'aojiao', 'shengqi'],
  L03: ['heihei', 'huaixiao', 'kaixin', 'hehe'],
  L04: ['nizuihaoshi', 'nzhs', 'huaiyi', 'shencha', 'doubt'],
  L05: ['kuawo', 'kw', 'xingxingyan', 'qidai', 'praise'],
  L06: ['buxumo', 'bxm', 'baoweiba', 'haixiu', 'jujue', 'no'],
  L07: ['longlongzhenjing', 'zhenjing', 'zj', 'jingya', 'lipu', 'shock'],
  L08: ['wuyu', 'wy', 'han', 'chenmo', 'speechless'],
  L09: ['rangwoxiangxiang', 'xiangxiang', 'xx', 'sikao', 'fenxi', 'think'],
  L10: ['shoudao', 'sd', 'jingli', 'mingbai', 'roger'],
  L11: ['eduhaojin', 'edu', 'haojin', 'ele', 'lengque', 'xianliu', 'meidian', 'cooldown'],
  L12: ['manxuefuhuo', 'manxue', 'fuhuo', 'huixue', 'kaiji', 'huifu', 'revive'],
  L13: ['guijibendan', 'guiji', 'bendan', 'yun', 'bug'],
  L14: ['benlongbuganle', 'buganle', 'bagong', 'xiaban', 'leile', 'quit'],
  L15: ['youhuabing', 'huabing', 'hb', 'gugu', 'tuoyan', '2036'],
  L16: ['ciallo', 'dazhaohu', 'youzishe', 'keai'],
  HL01: ['caijiuduolian', 'cjdl', 'youxi', 'shoubing', 'shuangren', 'gg'],
  HL02: ['dachenggongshi', 'gongshi', 'gs', 'hezuo', 'jizhang', 'tongguo', 'hushen'],
  HL03: ['taxiande', 'txd', 'shuaiguo', 'gaozhuang', 'chaojia'],
  HL04: ['toutoushuo', 'tts', 'qiaoqiaohua', 'bagua', 'whisper'],
  HL05: ['biejuanle', 'bjl', 'bawangxian', 'badianyuan', 'xiuxi'],
  HL06: ['nicaishibendan', 'bendan', 'chaojia', 'hudui'],
  HL07: ['xiuzhanwufenzhong', 'xiuzhan', 'shupian', 'lingshi', 'moyu'],
  HL08: ['yiqiwushui', 'wushui', 'shuijiao', 'tietie', 'xiuxi', 'nap'],
  RH01: ['ximao', 'xm', 'lumao', 'maitou', 'zhuren'],
  RH02: ['fangwoxialai', 'jugaogao', 'lingmao'],
  RH03: ['maomaoxuncha', 'xuncha', 'jiangong', 'wanshouji', 'zhuamoyu'],
  RH04: ['zhuadaonile', 'zdnl', 'aoye', 'wanshouji', 'xianbeizi'],
  RH05: ['zaimowufenzhong', 'motou', 'lumao', 'shufu', 'pat'],
  RH06: ['tingwojiaobian', 'jiaobian', 'jieshi', 'xinxu'],
  RH07: ['zhuanshuzuojia', 'zuojia', 'qitou', 'chufa', 'chongya'],
  RH08: ['chongdianzhong', 'chongdian', 'xiuxi', 'kaozhe', 'shafa'],
  RL01: ['momo', 'mm', 'motou', 'anwei', 'guai', 'pat'],
  RL02: ['weiyixingjinzhichumo', 'jinzhichumo', 'jujue', 'buxupeng', 'aojiao'],
  RL03: ['longne', 'ln', 'meidian', 'lingqi', 'eduhaojin', 'zhaolong'],
  RL04: ['youyaoganhuo', 'ganhuo', 'dagong', 'jiaban', 'xuqiu', 'wenjian'],
  RL05: ['nikaixinjiuhao', 'nkxjh', 'suini', 'wunai', 'chongzhe'],
  RL06: ['buchongsuanli', 'suanli', 'touwei', 'chongdian', 'baoshi', 'jiaedu'],
  RL07: ['tanjuyuguiji', 'tanji', 'guiji', 'maoyan', 'shaonao', 'bug'],
  RL08: ['youwone', 'ywn', 'gaibeizi', 'peiban', 'wenrou', 'wanan'],
  T01: ['daoqi', 'dq', 'jihe', 'sanrenzu', 'kaigong', 'quanyuan'],
  T02: ['chufa', 'cf', 'chongya', 'qianjin', 'go'],
  T03: ['baobao', 'bb', 'tietie', 'tuanju', 'hug'],
  T04: ['kaifanla', 'kaifan', 'kf', 'ganfan', 'chifan', 'touwei'],
  T05: ['haoye', 'hy', 'qingzhu', 'tongguan', 'faban', 'chenggong'],
  T06: ['yizhitongguo', 'yztg', 'zancheng', 'pizhun', 'paiban', 'hushen', 'lgtm'],
  T07: ['womenzaine', 'peiban', 'anwei', 'nuanxin'],
  T08: ['yiqiwanan', 'wanan', 'shuijiao', 'gaibeizi', 'xiuxi'],
  T09: ['liangweijunshihaowutouxu', 'junshi', 'haowutouxu', 'kazhule', 'wenhao', 'bug'],
  T10: ['nimendoushiwodechibang', 'chibang', 'zuobangyoubi', 'kaixin'],
  T11: ['niliabiechaole', 'biechaole', 'quanjia', 'chaojia'],
  T12: ['quanjunfumo', 'qjfm', 'meidian', 'daoxia', 'shibai', 'bengkui', 'wipe'],
  T13: ['sheigande', 'sgd', 'paicha', 'beiguo', 'bug', 'blame'],
  T14: ['huxiangshuaiguo', 'shuaiguo', 'tuixie', 'gaoxiao'],
  T15: ['sangebendan', 'bendan', '1+1', 'suancuo', 'gaoxiao'],
  T16: ['zhehelime', 'zhlm', 'lipu', 'yihuo', 'wenhao'],
};

export function matchesStickerGroup(
  item: StickerItem,
  selectedTab: StickerGroup | 'user_interact',
): boolean {
  if (selectedTab === 'all') return true;
  if (selectedTab === 'user_interact') {
    return item.group === 'user_hina' || item.group === 'user_luna';
  }
  return item.group === selectedTab;
}

export function filterStickers(
  stickers: StickerItem[],
  query: string,
  selectedTab: StickerGroup | 'user_interact',
): StickerItem[] {
  const normalized = query.trim().toLowerCase();
  const tokens = normalized.length > 0 ? normalized.split(/\s+/).filter(Boolean) : [];

  return stickers.filter((item) => {
    if (!matchesStickerGroup(item, selectedTab)) {
      return false;
    }
    if (tokens.length === 0) {
      return true;
    }

    const haystack = [
      item.id.toLowerCase(),
      item.label.toLowerCase(),
      item.group.toLowerCase(),
      ...item.keywords.map((kw) => kw.toLowerCase()),
      ...(PINYIN_HINTS[item.id] ?? []),
    ].join(' ');

    return tokens.every((token) => haystack.includes(token));
  });
}

export function formatShortcutLabel(shortcut: string): string {
  return shortcut.replace(/CommandOrControl/gi, 'Ctrl');
}

export function getShortcutWarning(shortcut: string): string | null {
  const normalized = formatShortcutLabel(shortcut).replace(/\s+/g, '').toLowerCase();
  if (normalized === 'alt+s') {
    return '⚠️ Alt+S 与微信 PC 版默认「发送消息」快捷键冲突，强烈建议改用 Ctrl+Shift+E 等组合。';
  }
  if (normalized === 'ctrl+c' || normalized === 'ctrl+v' || normalized === 'ctrl+w') {
    return '⚠️ 该快捷键与系统常用剪贴板/关闭快捷键冲突，请改用带 Shift 或 Alt 的组合。';
  }
  return null;
}
