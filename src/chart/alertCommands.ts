export type AlertAction = 'list_chart_alerts' | 'list_drawing_alert_levels' | 'add_chart_alert' | 'remove_chart_alert'

export interface AlertCommand {
  action: AlertAction
  args: {
    id?: string
    symbol?: string
    drawingId?: string
    levelIndex?: number
    price?: number
    condition?: 'touch' | 'above' | 'below' | 'enter' | 'exit'
  }
  resolve: (result: unknown) => void
}
