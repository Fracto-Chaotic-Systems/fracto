// Minimal installed-controller contract. No Docker or host operations.
export async function verify(probe,loadManagedEnvironment){
  const root = ".", current={Id:"old"}, registry={model_digest:"fixture",current:{}};
  const state={previous:{}}, id="candidate";
  const runtimeEnvironment=await loadManagedEnvironment(root);
  await Promise.resolve();
  state.baseline_inference=await probe(current.Id,'probe-inference.mjs',[registry.model_digest]);state.previous.inference=state.baseline_inference;
  {
    const inference=await probe(id,'probe-inference.mjs',[registry.model_digest]);
    await probe(id,"probe-schema.mjs");
  }
  await probe(id,"probe-coverage-source.mjs");
  await probe(id,"probe-schema.mjs");
  const retained=state.baseline_inference||registry.current.inference;
  const inference=await probe(id,'probe-inference.mjs',[registry.model_digest,retained?.request_id||'']);if(retained&&inference.retained_result_sha256!==retained.result_sha256)throw Error('Existing AI result did not survive the upgrade');
  return {inference,runtimeEnvironment};
}
