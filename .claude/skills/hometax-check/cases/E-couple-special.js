const sp = [["r", "mrdcJntNeYn23_input_0"], ["f", "prsRenEqty23", "50"], ["f", "spsRenEqty23", "50"], ["r", "prsRenTxpr23_input_0"]];
globalThis.__con = [];
const a = await globalThis.full(page, shot, context, DIR, { name: "E-g1", one: "여", price: 2000000000, jnt: "여", eq: 50, pre: sp });
return { E: [a.row, a.dlg, a.NOPOP, a.POPEMPTY, a.result], con: globalThis.__con.slice(0, 15), pages: context.pages().map(p => p.url().slice(60, 140)) };
