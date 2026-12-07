export interface DrawingTool {
  id: string
  label: string
  overlay: string
  icon: string
}

export const DRAWING_TOOLS: DrawingTool[] = [
  { id: 'cursor', label: 'Cursor', overlay: '', icon: '↖' },
  { id: 'segment', label: 'Trend line', overlay: 'segment', icon: '／' },
  { id: 'horizontal', label: 'Horizontal line', overlay: 'horizontalStraightLine', icon: '―' },
  { id: 'ray', label: 'Ray', overlay: 'rayLine', icon: '↗' },
  { id: 'vertical', label: 'Vertical line', overlay: 'verticalStraightLine', icon: '│' },
  { id: 'channel', label: 'Parallel channel', overlay: 'parallelStraightLine', icon: '▱' },
  { id: 'fib', label: 'Fibonacci retracement', overlay: 'fibonacciLine', icon: '⌁' },
  { id: 'rectangle', label: 'Rectangle', overlay: 'chartRectangle', icon: '▭' },
  { id: 'ruler', label: 'Ruler', overlay: 'chartRuler', icon: '↔' },
  { id: 'long', label: 'Long position', overlay: 'chartPositionLong', icon: '↑' },
  { id: 'short', label: 'Short position', overlay: 'chartPositionShort', icon: '↓' },
  { id: 'brush', label: 'Brush', overlay: 'brush', icon: '〰' }
]
