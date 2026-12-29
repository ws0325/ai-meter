// QuotaWink mark for the share canvas. Same artwork as public/mark.svg (1024 grid).
// Synchronous on purpose: drawing and copying stay inside the user gesture.
export function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size / 1024, size / 1024)
  const tile = new Path2D('M1024.0 512.0L1023.7 669.3L1022.9 719.5L1021.5 755.8L1019.5 785.2L1016.9 810.2L1013.8 832.1L1010.1 851.6L1005.8 869.3L1000.9 885.3L995.4 900.0L989.2 913.5L982.4 926.0L974.9 937.4L966.7 948.0L957.7 957.7L948.0 966.7L937.4 974.9L926.0 982.4L913.5 989.2L900.0 995.4L885.3 1000.9L869.3 1005.8L851.6 1010.1L832.1 1013.8L810.2 1016.9L785.2 1019.5L755.8 1021.5L719.5 1022.9L669.3 1023.7L512.0 1024.0L354.7 1023.7L304.5 1022.9L268.2 1021.5L238.8 1019.5L213.8 1016.9L191.9 1013.8L172.4 1010.1L154.7 1005.8L138.7 1000.9L124.0 995.4L110.5 989.2L98.0 982.4L86.6 974.9L76.0 966.7L66.3 957.7L57.3 948.0L49.1 937.4L41.6 926.0L34.8 913.5L28.6 900.0L23.1 885.3L18.2 869.3L13.9 851.6L10.2 832.1L7.1 810.2L4.5 785.2L2.5 755.8L1.1 719.5L0.3 669.3L0.0 512.0L0.3 354.7L1.1 304.5L2.5 268.2L4.5 238.8L7.1 213.8L10.2 191.9L13.9 172.4L18.2 154.7L23.1 138.7L28.6 124.0L34.8 110.5L41.6 98.0L49.1 86.6L57.3 76.0L66.3 66.3L76.0 57.3L86.6 49.1L98.0 41.6L110.5 34.8L124.0 28.6L138.7 23.1L154.7 18.2L172.4 13.9L191.9 10.2L213.8 7.1L238.8 4.5L268.2 2.5L304.5 1.1L354.7 0.3L512.0 0.0L669.3 0.3L719.5 1.1L755.8 2.5L785.2 4.5L810.2 7.1L832.1 10.2L851.6 13.9L869.3 18.2L885.3 23.1L900.0 28.6L913.5 34.8L926.0 41.6L937.4 49.1L948.0 57.3L957.7 66.3L966.7 76.0L974.9 86.6L982.4 98.0L989.2 110.5L995.4 124.0L1000.9 138.7L1005.8 154.7L1010.1 172.4L1013.8 191.9L1016.9 213.8L1019.5 238.8L1021.5 268.2L1022.9 304.5L1023.7 354.7Z')
  const base = ctx.createLinearGradient(0, 0, 0, 1024)
  base.addColorStop(0, '#444959')
  base.addColorStop(1, '#191C26')
  ctx.fillStyle = base
  ctx.fill(tile)
  // The rim is centred on the edge and clipped, so only the inner 14 units show.
  ctx.save()
  ctx.clip(tile)
  const rim = ctx.createLinearGradient(0, 0, 0, 1024)
  rim.addColorStop(0, 'rgba(255,255,255,.42)')
  rim.addColorStop(0.45, 'rgba(255,255,255,.14)')
  rim.addColorStop(1, 'rgba(255,255,255,.1)')
  ctx.strokeStyle = rim
  ctx.lineWidth = 28
  ctx.stroke(tile)
  ctx.restore()
  ctx.fillStyle = '#050608'
  ctx.beginPath()
  ctx.roundRect(112, 302, 800, 420, 210)
  ctx.fill()
  ctx.fillStyle = '#FFD04F'
  ctx.beginPath()
  ctx.arc(335, 512, 124, 0, Math.PI * 2)
  ctx.fill()
  ctx.fill(new Path2D('M586.27 497.12H791.73A21.08 21.08 0 0 1 812.77 519.47A124 124 0 0 1 565.23 519.47A21.08 21.08 0 0 1 586.27 497.12Z'))
  ctx.restore()
}
