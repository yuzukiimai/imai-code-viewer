// 画面の一番外側。URL で、フォルダを選ぶ画面とプロジェクトの画面を切り替える。
import { ProjectPicker } from "../features/projects/ProjectPicker.tsx";
import { Workspace } from "../features/workspace/Workspace.tsx";
import { useRoute } from "./route.ts";

export function App() {
  const route = useRoute();
  if (route.page === "picker") return <ProjectPicker />;
  return <Workspace key={route.id} route={route} />;
}
