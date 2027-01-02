import { expect, it, vi } from 'vitest';
import { WorkFolder } from '../../src/room/folder';
import { createOfficeRoom } from '../../src/room/createOfficeGame';

const engine = vi.hoisted(() => ({ game: null as any }));
vi.mock('phaser', () => ({ default: {
  AUTO: 0, CANVAS: 1, Scale: { FIT: 3, NO_CENTER: 0 },
  Game: class { constructor(options: any) { engine.game.options = options; return engine.game; } },
}}));
vi.mock('../../src/room/OfficeScene', () => ({ OfficeScene: class {} }));

// Record actual display mutations. A killed tween never receives onComplete.
function folder() {
  const active = new Map<any,any>();
  const sprite = () => new Proxy<any>({ scale:1, alpha:1, visible:true }, {
    get(obj,key,receiver) {
      if (key in obj) return obj[key];
      return (value:any,y:any) => {
        if (key==='setPosition') Object.assign(obj,{x:value,y});
        if (key==='setScale') obj.scale=value;
        if (key==='setAlpha') obj.alpha=value;
        if (key==='setVisible') obj.visible=value;
        return receiver;
      };
    },
  });
  const f:any = new WorkFolder({
    add: new Proxy({}, {get:()=>sprite}),
    tweens:{
      add(t:any){active.set(t.targets,t);},
      killTweensOf(xs:any){for(const x of [xs].flat())active.delete(x);},
    },
  } as any);
  function finish(){
    for(const [target,t] of [...active]){
      if(!active.delete(target))continue;
      if(t.done)target.done=1;
      if(t.scale===1)target.setScale(1);
      if(t.alpha===1)target.setAlpha(1);
      t.onUpdate?.(); t.onComplete?.();
    }
  }
  return {f,finish};
}

it('a repeated approval after an interrupted stamp stays legible',()=>{
  const {f,finish}=folder();
  for(const mark of ['waiting','approved','approved']){
    f.show({mark,label:'sample'},'boss-office',false,false);
  }
  finish();
  expect(f.stamp.visible).toBe(true);
  expect(f.stamp.alpha).toBe(1);
  expect(f.stamp.scale).toBe(1);
});

it('an interrupted arrival settles exactly and allows reading',()=>{
  const {f,finish}=folder();
  const show=()=>f.show({mark:null,label:'sample'},'meeting-table',true,false);
  show();
  const {x,y}=f.body;
  expect(Number.isFinite(x)).toBe(true);
  f.body.setPosition(x-1,y).setScale(1.02);
  show(); finish(); f.animate(300);
  expect([f.body.x,f.body.y,f.body.scale,f.scan.visible]).toEqual([x,y,1,true]);
});

function room(check:(controller:any,game:any,resize:()=>void)=>void){
  let width=0, height=0, callback:any;
  const parent={get clientWidth(){return width;},get clientHeight(){return height;},
    getBoundingClientRect:()=>({width,height})};
  const sizes:number[][]=[];
  const scale={parentSize:{width:0,height:0},baseSize:{width:880,height:520},
    displaySize:{setParent:vi.fn()},refresh(){sizes.push([this.parentSize.width,this.parentSize.height]);},
    setParentSize(w:number,h:number){Object.assign(this.parentSize,{width:w,height:h});this.refresh();}};
  engine.game={scale,sizes,loop:{sleep:vi.fn(),wake:vi.fn()},destroy:vi.fn()};
  vi.stubGlobal('ResizeObserver',class {
    constructor(cb:any){callback=cb;}
    observe(){} disconnect(){}
  });
  try{
    const controller=createOfficeRoom({parent,initialView:{},initialSelectedDesk:'builder',reducedMotion:false} as any);
    const resize=()=>callback([{target:parent,contentRect:{width,height}}]);
    resize();
    width=660;height=390;
    check(controller,engine.game,resize);
  }finally{vi.unstubAllGlobals();}
}

it('does not refresh at zero size and uses the new parent on the first resize',()=>{
  room((_,game,resize)=>{
    resize();
    expect(game.sizes.length).toBeGreaterThan(0);
    expect(game.sizes.every(([w,h]:number[])=>w===660 && h===390)).toBe(true);
  });
});

it('uses the planned Canvas renderer',()=>{
  room((_,game)=>expect(game.options.type).toBe(1));
});

it('sleeps the hidden room and wakes it on return',()=>{
  room((controller,game,resize)=>{
    resize();
    controller.setActive(false);
    expect(game.loop.sleep).toHaveBeenCalled();
    controller.setActive(true);
    expect(game.loop.wake).toHaveBeenCalled();
  });
});
