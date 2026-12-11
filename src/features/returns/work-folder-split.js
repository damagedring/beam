export function createReturnWorkSplitPanel({view,l,workList,confirmSplit,repo,page,run,error,isOpen,showCreated}) {
  const {body,el,row,status}=view;
  function splitMessage(reason){
    if(reason==='complete')return l('완료 당시 기록을 확인할 수 없어 분리하지 않았어요. 원본은 그대로예요.','The original completion evidence could not be verified. Nothing was split.');
    if(reason==='scope')return l('매장 또는 스캔 입력을 확인한 뒤 다시 시도해 주세요.','Check the store and pending input, then try again.');
    if(reason==='capacity')return l('작업 개수 한도에 도달했어요.','The work limit was reached.');
    return l('보류·이전 이력 또는 연결된 검수 기록이 있어 분리할 수 없어요. 원본은 그대로예요.',
      'Held or linked evidence prevents splitting. The original is unchanged.');
  }
  function selectSplit(job,back){
    const {orders}=workList.splitWork(job.batch);
    page(l('ASN 분리','Split ASN'),back);
    if(!orders?.length){error(splitMessage('scope'));return;}
    body.append(el('p',l('옮길 ASN을 선택하세요. 나머지 기록은 원래 작업에 남아요.',
      'Choose the ASN to move. The other records stay in the original work.')));
    for(const order of orders){
      const option=row(order.label,[order.store,order.qty+' EA'].filter(Boolean).join(' · '),async()=>{
       await run(async()=>{
        const revision=workList.workRevision();
        const plan=workList.splitWork(job.batch,order.id);
        if(plan.reason){error(splitMessage(plan.reason));return;}
        const ids=new Set(plan.moved.map(event=>event.id));
        const folders=await repo.list();
        if(folders.some(folder=>folder.batches.includes(job.batch)||
          folder.selection.observations.some(event=>ids.has(event.id)))){
          error(l('폴더에 연결된 기록은 분리하지 않았어요. 원본은 그대로예요.',
            'This evidence is linked to a folder. The original is unchanged.'));return;
        }
        if(!isOpen())return;
        if(revision!==workList.workRevision()){error(l('작업이 바뀌었어요. 분리하지 않았어요.','Work changed. Nothing was split.'));return;}
        if(!await confirmSplit(l(
          order.store+' · '+order.label+' ('+order.qty+' EA) 스캔을 새 작업으로 옮길까요? 작업 이름과 실물 반송장번호는 원래 작업에 남아요.',
          'Move '+order.store+' · '+order.label+' ('+order.qty+' EA) to new work? The original keeps its name and physical waybill.'
        )))return;
        const latestFolders=await repo.list();
        if(!isOpen()||revision!==workList.workRevision()||latestFolders.some(folder=>folder.batches.includes(job.batch)||
          folder.selection.observations.some(event=>ids.has(event.id)))){
          error(l('작업이나 폴더가 바뀌었어요. 분리하지 않았어요.','Work or folders changed. Nothing was split.'));return;
        }
        const result=workList.splitWork(job.batch,order.id,true);
        if(!result.batch){error(splitMessage(result.reason));return;}
        const created=workList.list().find(w=>w.batch===result.batch);
        if(created)showCreated(created);
        status.textContent=l('새 작업으로 분리했어요.','Moved to new work.');
       });
       if(option.isConnected)option.focus({preventScroll:true});
      });
      body.append(option);
    }
  }
  return selectSplit;
}
