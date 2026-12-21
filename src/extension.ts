import { provisioning } from "./features/provision";
import * as v from "vscode";
import { views, XRPContext, XRPFeature } from "./core";
import { program } from "./features/program";
import { connection } from "./features/connection";
import { tools } from "./features/tools";
import { maintenance } from "./features/maintenance";
import { drive } from "./providers/google";
export function activate(c: v.ExtensionContext) {
  const x = new XRPContext(c);
  const features: XRPFeature[] = [
    connection,
    program,
    drive,
    maintenance,
    provisioning,
    tools,
  ];
  for (const feature of features) {
    feature.activate(x);
    if (feature.dispose) x.add(new v.Disposable(() => feature.dispose!()));
  }
  views(x);
}
