export const isReview = action => /^modify\s*review$/i.test(action.name.trim());
export const reviewLabels = {
  stage: "项目阶段", department: "问题责任部门", domain: "问题领域",
  category: "缺陷分类", subCategory: "二级分类", module: "修改模块", method: "解决方式",
  changes: "修改内容", scope: "波及范围", tests: "测试建议", selfTest: "开发自验结果",
  cause: "问题根因", risk: "问题引入风险", solution: "解决方案"
};

export const reviewSelects = ["stage", "department", "domain", "category", "subCategory", "module", "method"];

export const labels = items => (items || []).map(item => Array.isArray(item) ? item[0] : item)
  .filter(value => typeof value === "string" && value.trim() && !/^(请选择|select)$/i.test(value.trim()));

export function children(items, parent) {
  return (items || []).find(item => Array.isArray(item) && item[0] === parent)?.[1] || [];
}

export function reviewText(issue, advice) {
  const plan = advice.review || {};
  const title = issue.summary;
  const check = plan.steps || advice.commonComment || "按工单复现步骤验证「" + title + "」，对照预期结果复测。";
  const solution = plan.solution || plan.changes || advice.commonComment || "针对「" + title + "」核对相关实现并补充回归验证。";
  return {
    changes: "【修改说明】" + (plan.changes || solution),
    tests: "【测试步骤】：" + check + "\n【注意事项】：" + (plan.notes || "覆盖正常流程、异常场景和原有功能回归。"),
    selfTest: "【验证步骤】：" + check + "\n【实测结果】：待填写\n【验证结论】：待确认",
    cause: "初步判断（待核实）：" + (plan.cause || advice.analysis),
    risk: plan.risk || "风险等级待评估。重点回归「" + title + "」及关联功能，检查是否引入行为变化。",
    solution: "建议方案：" + solution
  };
}
