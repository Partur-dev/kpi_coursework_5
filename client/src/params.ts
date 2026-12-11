import { defineParams } from '@sveltejs/kit/params';

export const params = defineParams({
  // id у шляху /c/[id=integer]: «abc» чи «0» — не діалог, а 404
  integer: (param) => (/^[1-9]\d*$/.test(param) ? Number(param) : undefined),
});
