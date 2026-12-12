/**
 * 详情面板显示哪个节点(DriveView 宽屏固定在右侧时,跟着列表的选中切换)。
 *
 * 规则只有一条:描述正写着、还没保存时,不跟着切——继续显示正在写的那个,
 * 等用户「保存」或「放弃」之后再切到最新选中的。否则一律跟随。
 */
export function nextShownId(shown: string | null, requested: string | null, dirty: boolean): string | null {
  if (dirty && shown !== null && shown !== requested) return shown
  return requested
}

/** 选中已经换了,但因为描述没保存还停在旧的那个上:顶部要出「描述还没保存」的提示条 */
export function switchHeld(shown: string | null, requested: string | null, dirty: boolean): boolean {
  return dirty && shown !== null && shown !== requested
}
