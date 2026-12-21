"""Generate offline completion signatures from the bundled XRPLib."""
from pathlib import Path
import ast

out = Path("resources/stubs/XRPLib")
out.mkdir(parents=True, exist_ok=True)


def signatures(nodes):
    for node in nodes:
        if isinstance(node, ast.ClassDef):
            node.body = list(signatures(node.body)) or [ast.Expr(ast.Constant(Ellipsis))]
            for fn in node.body:
                if isinstance(fn, ast.FunctionDef) and fn.name.startswith("get_default_"):
                    fn.returns = ast.Constant(node.name)
            yield node
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            node.args.defaults = [ast.Constant(Ellipsis) for _ in node.args.defaults]
            node.body = [ast.Expr(ast.Constant(Ellipsis))]
            yield node
        if isinstance(node, ast.ImportFrom) and node.level:
            yield node
        if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
            if isinstance(node.value, ast.Call) and isinstance(node.value.func, ast.Attribute) and node.value.func.attr.startswith("get_default"):
                yield ast.AnnAssign(node.targets[0], node.value.func.value, None, 1)
            elif node.targets[0].id.isupper() and not node.targets[0].id.startswith("_"):
                yield ast.AnnAssign(node.targets[0], ast.Name("int", ast.Load()), None, 1)
        if isinstance(node, ast.If):
            yield from signatures(node.body)


for src in Path("resources/libraries/XRPLib").glob("*.py"):
    module = ast.parse(src.read_text())
    module.body = list(signatures(module.body))
    text = ast.unparse(ast.fix_missing_locations(module))
    (out / (src.stem + ".pyi")).write_text("from machine import Pin, ADC, PWM, I2C, Timer\n"+text+"\n")
