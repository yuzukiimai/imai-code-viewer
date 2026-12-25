// 画面の入口。
import { render } from "preact";
import { App } from "./app/App.tsx";
import "./styles/theme.css";
import "./styles/layout.css";
import "./styles/code.css";
import "./styles/threads.css";
import "./styles/markdown.css";
import "./styles/learn.css";
import "./styles/nav.css";
import "./styles/changes.css";
import "./styles/git.css";
import "./styles/map.css";

render(<App />, document.getElementById("app")!);
