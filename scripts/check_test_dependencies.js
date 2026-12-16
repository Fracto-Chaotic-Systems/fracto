import { declared_task_services, run_declared_task } from "./run_owned_task.js";

try {
  const services = declared_task_services("check_test_dependencies");
  if (!services.includes("fracto-ui"))
    throw new Error("UI test dependency check is missing. Update the fracto-ui checkout together with the root checkout before running npm run check.");
  for (const service of services)
    await run_declared_task("check_test_dependencies", [], service);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
