import { physicalGrade } from './physical-count-model.js';

export function physicalReviewRow(row, {finished,node,l,sheets,conditionLabel,onCorrect}) {
  const container = node('div'), rowTitle = node('strong', [row.sku || row.code, row.grade || l('등급 미확인', 'Grade not confirmed'), '× '+row.qty].join(' · '));
  container.className = 'physical-row';
  container.append(rowTitle);
  if (finished) return container;
  const edit = node('details'), form = node('form');
  edit.append(node('summary', l('수정', 'Edit')), form);
  const field = (label, value, limit) => {
    const wrapper = node('label'), control = node('input');
    control.value = value; control.required = true; control.maxLength = limit; control.autocomplete = 'off';
    wrapper.append(node('span',label),control); form.append(wrapper); return control;
  };
  const sku = field('SKU', row.sku, 160), rowGrade = node('select'), gradeLabel = node('label');
  rowGrade.required = true;
  rowGrade.append(new Option(l('등급 선택','Select grade'), ''), ...sheets.map(sheet =>
    new Option([conditionLabel(sheet.condition),sheet.code].filter(Boolean).join(' · '),sheet.code)));
  rowGrade.value = row.grade;
  gradeLabel.append(node('span', l('제품 등급', 'Product grade')),rowGrade); form.append(gradeLabel);
  const qty = row.qty > 1 ? field(l('수정할 수량','Units to correct'), String(row.qty), 9) : null;
  if (qty) { qty.type = 'number'; qty.min = '1'; qty.max = String(row.qty); qty.step = '1'; }
  const apply = node('button', l('수정 저장', 'Save correction')); form.append(apply);
  form.onsubmit = e => {
    e.preventDefault();
    const nextSku = sku.value.trim(), nextGrade = physicalGrade(rowGrade.value);
    const amount = qty ? Number(qty.value) : 1;
    if (!nextSku || !nextGrade || !Number.isSafeInteger(amount) || amount < 1 || amount > row.qty) return;
    onCorrect(row.ids, {sku:nextSku,grade:nextGrade,qty:amount});
  };
  container.append(edit);
  return container;
}
