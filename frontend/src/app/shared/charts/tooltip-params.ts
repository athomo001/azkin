// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import type { DefaultLabelFormatterCallbackParams } from 'echarts';

/** Parámetro de un tooltip de ECharts; con `trigger: 'axis'` trae además el valor del eje. */
export type TooltipParam = DefaultLabelFormatterCallbackParams & { axisValue?: string | number };

/** ECharts pasa un parámetro o una lista según el `trigger`; siempre devuelve la lista. */
export function tooltipParams(params: TooltipParam | TooltipParam[]): TooltipParam[] {
  return Array.isArray(params) ? params : [params];
}

/** Valor Y de un punto `[x, y]` (o el valor plano en series por categorías). */
export function pointY(param: TooltipParam): unknown {
  return Array.isArray(param.value) ? param.value[1] : param.value;
}

/** Valor X de un punto `[x, y]`, o el valor del eje si el punto no lo trae. */
export function pointX(param: TooltipParam | undefined): string | number | undefined {
  if (!param) return undefined;
  return Array.isArray(param.value) ? (param.value[0] as string | number) : param.axisValue;
}

/** Los puntos de latencia marcan con `isLocalNetworkDown` un corte de Internet del servidor. */
export function isLocalNetworkDownPoint(param: TooltipParam): boolean {
  const data = param.data as { isLocalNetworkDown?: boolean } | null | undefined;
  return !!data?.isLocalNetworkDown;
}
