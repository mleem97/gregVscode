import * as vscode from "vscode";
import { inspectMod, inspectUxml, inspectRuntime } from "./modDiagnostics";

function scanner(doc: vscode.TextDocument) {
  if (doc.languageId === "csharp") return inspectMod;
  if (doc.languageId === "greg-uxml") return inspectUxml;
  if (
    /(?:^|[\\/])(?:Latest\.log|Player\.log|doctor\.json)$/i.test(doc.fileName)
  )
    return inspectRuntime;
  return undefined;
}

export function registerProblems(ctx: vscode.ExtensionContext): void {
  const issues = vscode.languages.createDiagnosticCollection("gregcore-source");
  const pending = new Map<vscode.TextDocument, NodeJS.Timeout>();
  function cancel(doc: vscode.TextDocument) {
    clearTimeout(pending.get(doc));
    pending.delete(doc);
  }
  function refresh(doc: vscode.TextDocument) {
    cancel(doc);
    const scan = scanner(doc);
    if (
      !scan ||
      !vscode.workspace
        .getConfiguration("gregcore", doc.uri)
        .get("sourceDiagnostics", true) ||
      doc.offsetAt(doc.lineAt(doc.lineCount - 1).range.end) > 512_000
    ) {
      issues.delete(doc.uri);
      return;
    }
    issues.set(
      doc.uri,
      scan(doc.getText()).map((hit) => {
        const range = new vscode.Range(
          doc.positionAt(hit.start),
          doc.positionAt(hit.end),
        );
        const problem = new vscode.Diagnostic(
          range,
          hit.message,
          vscode.DiagnosticSeverity.Warning,
        );
        problem.source = "GregLint · " + hit.source;
        problem.code = hit.code;
        return problem;
      }),
    );
  }
  ctx.subscriptions.push(
    issues,
    vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.workspace.onDidSaveTextDocument(refresh),
    vscode.workspace.onDidChangeTextDocument(({ document }) => {
      if (!scanner(document)) return;
      cancel(document);
      pending.set(document, setTimeout(refresh, 200, document));
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      cancel(doc);
      issues.delete(doc.uri);
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("gregcore.sourceDiagnostics"))
        vscode.workspace.textDocuments.forEach(refresh);
    }),
    {
      dispose() {
        pending.forEach(clearTimeout);
        pending.clear();
      },
    },
  );
  vscode.workspace.textDocuments.forEach(refresh);
}
