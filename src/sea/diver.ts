import { Container, Graphics } from 'pixi.js';

/**
 * 옆에서 본 다이버. 머리가 위(-y)를 향하도록 그리고 rotation으로 돌려요.
 * 0 = 머리 위 (상승), PI = 머리 아래 (하강), PI/2 = 엎드려 수면에 떠 있기
 */
export class Diver {
  readonly view = new Container();
  private legs = new Container();
  private kickT = 0;
  private kickAmount = 0;
  rotationTarget = Math.PI / 2;

  constructor(suit: number, accent: number, fin: number) {
    const v = this.view;

    // 다리와 핀 (따로 흔들려요)
    const legs = new Graphics();
    legs.roundRect(-8, 0, 7, 36, 3.5).fill(suit);
    legs.roundRect(1, 0, 7, 36, 3.5).fill(suit);
    legs.poly([-9, 32, -1, 32, 2, 74, -12, 74]).fill({ color: fin, alpha: 0.95 });
    legs.poly([0, 32, 8, 32, 11, 74, -3, 74]).fill({ color: fin, alpha: 0.85 });
    this.legs.addChild(legs);
    this.legs.y = 14;
    v.addChild(this.legs);

    const body = new Graphics();
    // 몸통 (슈트)
    body.roundRect(-10, -26, 20, 44, 10).fill(suit);
    body.rect(-10, -6, 20, 3).fill(accent);
    // 팔: 머리 위로 뻗은 유선형 자세
    body.roundRect(-9, -66, 6, 44, 3).fill(suit);
    body.roundRect(3, -66, 6, 44, 3).fill(suit);
    body.circle(-6, -66, 3.2).fill(0xf0c8a8);
    body.circle(6, -66, 3.2).fill(0xf0c8a8);
    // 머리와 후드
    body.circle(0, -36, 10).fill(suit);
    // 마스크 (얼굴은 +x 쪽)
    body.roundRect(3, -42, 9, 9, 3).fill(0x9fe7ff).stroke({ width: 1.5, color: 0x22313f });
    // 스노클
    body.roundRect(-11, -52, 3, 18, 1.5).fill(accent);
    v.addChild(body);
    v.rotation = this.rotationTarget;
  }

  /** kicking: 0~1, 발차기 세기 */
  update(dt: number, kicking: number) {
    this.kickAmount += (kicking - this.kickAmount) * Math.min(1, dt * 5);
    this.kickT += dt * (2 + 7 * this.kickAmount);
    this.legs.rotation = Math.sin(this.kickT) * 0.22 * this.kickAmount;

    let diff = this.rotationTarget - this.view.rotation;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.view.rotation += diff * Math.min(1, dt * 2.2);
  }
}
