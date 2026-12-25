/** 每塊骨頭：接在誰身上、對到動作捕捉的哪個關節、朝向哪個子關節 */
const both = (f) => [...f('.L', 'Left'), ...f('.R', 'Right')]
export const BONES = [
  { name: 'pelvis', joint: 'Hips' }, { name: 'belly', up: 'pelvis', joint: 'LowerBack' }, { name: 'chest', up: 'belly', joint: 'Spine1' }, { name: 'neck', up: 'chest', joint: 'Neck1' }, { name: 'head', up: 'neck', joint: 'Head' },
  ...both((s, side) => [
    { name: 'shoulder' + s, up: 'chest' }, { name: 'arm_upper' + s, up: 'shoulder' + s, joint: side + 'Arm', to: 'arm_lower' + s, aim: side + 'ForeArm' },
    { name: 'arm_lower' + s, up: 'arm_upper' + s, joint: side + 'ForeArm', to: 'hand' + s, aim: side + 'Hand' }, { name: 'hand' + s, up: 'arm_lower' + s, joint: side + 'Hand', to: 'finger_middle' + s, aim: side + 'HandIndex1' },
    { name: 'leg_upper' + s, up: 'pelvis', joint: side + 'UpLeg', to: 'leg_lower' + s, aim: side + 'Leg' }, { name: 'leg_lower' + s, up: 'leg_upper' + s, joint: side + 'Leg', to: 'foot' + s, aim: side + 'Foot' },
    { name: 'foot' + s, up: 'leg_lower' + s, joint: side + 'Foot', to: 'toe_index' + s, aim: side + 'ToeBase' },
  ]),
]

