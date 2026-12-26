import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { productSchema } from "@/lib/validations";
import { detectPiecesFromName, ensurePieceForBox } from "@/lib/pieces";
import { broadcast } from "@/lib/broadcast";
import { logChange } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";
import { logAudit, getClientIp } from "@/lib/audit";
import { isHelperRole, helperForbidden } from "@/lib/roles";
import { claimBarcode } from "@/lib/product-barcode";
import { getStockSuspects } from "@/lib/stock-suspect";
import type { Prisma } from "@prisma/client";

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    // El ayudante solo puede consultar productos para el POS (vender);
    // el inventario completo le está vedado.
    const isPosView = new URL(request.url).searchParams.get("view") === "pos";
 // view=pick: lista ligera para el selector manual de la subida de precios.
 const isPickView = new URL(request.url).searchParams.get("view") === "pick";
    if (isHelperRole(session.user.role) && !isPosView) {
      return helperForbidden("inventario");
    }

    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q");
    const field = searchParams.get("field");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1"));
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") || "50")));
    const skip = (page - 1) * limit;
    const departmentId = searchParams.get("departmentId");
    const supplierId = searchParams.get("supplierId");
    const priceMin = searchParams.get("priceMin");
    const priceMax = searchParams.get("priceMax");
    const costMin = searchParams.get("costMin");
    const costMax = searchParams.get("costMax");
    const stockMin = searchParams.get("stockMin");
    const stockMax = searchParams.get("stockMax");
    const minStockMin = searchParams.get("minStockMin");
    const minStockMax = searchParams.get("minStockMax");
    const active = searchParams.get("active");
    // pieces=only: solo productos "Pieza de ..." (piezas sueltas de una caja)
    const pieces = searchParams.get("pieces");
    // Filtros de la ventana de inventario (§11.3). Todos combinables y observables
    // en la URL (?lowStock=true&noImage=true...).
    const lowStock = searchParams.get("lowStock") === "true";
    const noImage = searchParams.get("noImage") === "true";
    const noSalesDays = parseInt(searchParams.get("noSalesDays") || "0", 10);
    const expiringDays = parseInt(searchParams.get("expiringDays") || "0", 10);
    const suspicious = searchParams.get("suspect") === "true";
    const sortParam = searchParams.get("sort") || "name";
    const dir: "asc" | "desc" = searchParams.get("dir") === "desc" ? "desc" : "asc";
    const SORTABLE = new Set(["name", "price", "cost", "stock", "minStock", "createdAt"]);

 const where: Prisma.ProductWhereInput = {};
 // FEAT-02: cada filtro es una condición independiente que se suma con AND,
 // así buscar + departamento + proveedor + rangos + estado se combinan todos
 // a la vez (antes el proveedor machacaba el OR de la búsqueda).
 const and: Prisma.ProductWhereInput[] = [];

 if (q) {
 if (field === "name") {
 and.push({ OR: [{ name: { contains: q } }] });
 } else if (field === "barcode") {
 and.push({ OR: [{ barcode: { contains: q } }] });
 } else {
 and.push({ OR: [{ barcode: { contains: q } }, { name: { contains: q } }] });
 }
 }

 if (departmentId) {
 where.departmentId = parseInt(departmentId);
 }

 if (supplierId) {
 if (supplierId === "none") {
 // Productos sin proveedor: ni supplierId directo ni línea de proveedor.
 and.push({ supplierId: null }, { productLines: { none: {} } });
 } else {
 const sid = parseInt(supplierId);
 and.push({ OR: [{ supplierId: sid }, { productLines: { some: { supplierId: sid } } }] });
 }
 }

 if (priceMin || priceMax) {
 const price: { gte?: number; lte?: number } = {};
 if (priceMin) price.gte = parseFloat(priceMin);
 if (priceMax) price.lte = parseFloat(priceMax);
 and.push({ price });
 }

 if (costMin || costMax) {
 const cost: { gte?: number; lte?: number } = {};
 if (costMin) cost.gte = parseFloat(costMin);
 if (costMax) cost.lte = parseFloat(costMax);
 and.push({ cost });
 }

 {
 const stock: { gte?: number; lte?: number; equals?: number } = {};
 if (stockMin) stock.gte = parseInt(stockMin);
 if (stockMax) stock.lte = parseInt(stockMax);
 if (searchParams.get("out") === "true") {
 // Agotados (exactamente 0) combinable con los demás filtros.
 if (stock.gte === undefined) stock.lte = 0;
 }
 if (Object.keys(stock).length > 0) and.push({ stock });
 }

 if (minStockMin || minStockMax) {
 const minStock: { gte?: number; lte?: number } = {};
 if (minStockMin) minStock.gte = parseInt(minStockMin);
 if (minStockMax) minStock.lte = parseInt(minStockMax);
 and.push({ minStock });
 }

 if (active === "true") where.active = true;
 if (active === "false") where.active = false;
 // El POS nunca muestra productos dados de baja: si queda un duplicado con
 // el mismo código, el escáner cobraba el registro viejo con precio viejo.
 if (isPosView) where.active = true;

 if (pieces === "only") {
 where.pieceOfProductId = { not: null };
 }

 if (lowStock) {
 // stock <= minStock — comparación entre dos columnas (Prisma field refs).
 and.push({ stock: { lte: prisma.product.fields.minStock } });
 }
 if (noImage) {
 where.imagePath = null;
 }
 if (noSalesDays > 0) {
 const sinceNoSales = new Date(Date.now() - noSalesDays * 86_400_000);
 where.saleItems = { none: { sale: { createdAt: { gte: sinceNoSales } } } };
 }
 if (expiringDays > 0) {
 const until = new Date(Date.now() + expiringDays * 86_400_000);
 where.batches = { some: { quantity: { gt: 0 }, expiresAt: { not: null, lte: until } } };
 }
 if (suspicious) {
 const rows = await getStockSuspects();
 and.push({ id: { in: rows.map((r) => r.productId) } });
 }
 if (and.length > 0) where.AND = and;

    const orderBy = (SORTABLE.has(sortParam) ? sortParam : "name") as "name" | "price" | "cost" | "stock" | "minStock" | "createdAt";

    const productQuery = isPosView || isPickView
      ? prisma.product.findMany({
          where,
          select: {
            id: true,
            name: true,
            barcode: true,
            price: true,
            cost: true,
            stock: true,
            minStock: true,
            active: true,
            departmentId: true,
            supplierId: true,
            loyaltyDiscount: true,
            soldByBox: true,
            imageUpdatedAt: true,
            unitsPerBox: true,
            boxRemainder: true,
          },
          orderBy: { [orderBy]: dir },
          skip,
          take: limit,
        })
      : prisma.product.findMany({
          where,
          include: {
            department: true,
            supplier: true,
            productLines: { include: { supplier: true } },
            batches: true,
            pieceChildren: {
              select: {
                id: true,
                name: true,
                barcode: true,
                price: true,
                cost: true,
                stock: true,
                active: true,
              },
              take: 1,
            },
          },
          orderBy: { [orderBy]: dir },
          skip,
          take: limit,
        });

    const [products, total] = await Promise.all([
      productQuery,
      prisma.product.count({ where }),
    ]);

    return Response.json({
      products,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasMore: skip + limit < total,
      },
    });
  } catch (error) {
    console.error("Error listing products:", error);
    return Response.json({ error: "Error al obtener productos" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (isHelperRole(session.user.role)) {
      return helperForbidden("inventario");
    }

    const body = await request.json();
    const parsed = productSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        { error: "Datos inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const detected = detectPiecesFromName(data.name);
    const piecesPerUnit = data.piecesPerUnit ?? detected?.pieces ?? null;
    const piecesTracked = data.piecesTracked ?? Boolean(detected);

    const soldByBox = data.soldByBox ?? false;
    const unitsPerBox = soldByBox ? data.unitsPerBox ?? null : null;

    // Support both old supplierId and new productLines
    const productLinesData = body.productLines;
    let supplierIdValue: number | null = data.supplierId ?? null;

    // If productLines provided, derive supplierId from primary line
    if (productLinesData && Array.isArray(productLinesData) && productLinesData.length > 0) {
      const primary = productLinesData.find((pl: { isPrimary: boolean }) => pl.isPrimary) || productLinesData[0];
      supplierIdValue = primary.supplierId;
    }

    const createdPieces: Array<{ id: number; name: string; barcode: string; piecesPerUnit: number }> = [];

    // Un código de barras pertenece a un solo producto vendible. Si otro
    // producto activo ya lo usa, se rechaza; si solo lo tiene uno inactivo
    // (producto dado de baja), se le libera para que no siga "sombrando" al
    // nuevo con su precio viejo.
    const barcodeClaim = await claimBarcode(prisma, data.barcode);
    if (!barcodeClaim.ok) {
      return Response.json(
        {
          error: `El código "${data.barcode}" ya lo usa el producto activo "${barcodeClaim.conflictName}". Usa otro código o da de baja ese producto.`,
        },
        { status: 409 }
      );
    }

    const product = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const created = await tx.product.create({
        data: {
          name: data.name,
          barcode: data.barcode,
          price: data.price,
          cost: data.cost,
          stock: data.stock,
          minStock: data.minStock,
          active: data.active,
          departmentId: data.departmentId ?? null,
          supplierId: supplierIdValue,
          piecesPerUnit,
          piecesTracked,
          soldByBox,
          unitsPerBox,
          ...(productLinesData && Array.isArray(productLinesData) && productLinesData.length > 0
            ? {
                productLines: {
                  create: productLinesData.map((pl: { supplierId: number; supplierPrice?: number | null; isPrimary?: boolean }) => ({
                    supplierId: pl.supplierId,
                    supplierPrice: pl.supplierPrice ?? null,
                    isPrimary: pl.isPrimary ?? false,
                  })),
                },
              }
            : {}),
        },
        include: {
          department: true,
          supplier: true,
          productLines: { include: { supplier: true } },
        },
      });

      // Un producto cuyo nombre termina en CT/(N) es una caja: se crea
      // automáticamente su producto pieza ("Pieza de ...", código S+), que
      // nace con piecesPerUnit = N y enlazada a su caja para siempre.
      if (created.piecesTracked && (created.piecesPerUnit ?? detected?.pieces)) {
        const pieces = created.piecesPerUnit ?? detected?.pieces ?? 0;
        if (pieces > 0) {
          const result = await ensurePieceForBox(tx, {
            id: created.id,
            name: created.name,
            barcode: created.barcode,
            price: created.price,
            cost: created.cost,
            departmentId: created.departmentId,
            supplierId: created.supplierId,
            productLines: productLinesData && Array.isArray(productLinesData) ? productLinesData : [],
          }, pieces);
          if (result?.created) {
            createdPieces.push({ ...result.piece, piecesPerUnit: pieces });
          }
        }
      }

      return created;
    });

    broadcast("product:create", { id: product.id });
    void logChange(getDeviceId(), "CREATE", "product", product.id, {
      id: product.id,
      name: product.name,
      barcode: product.barcode,
      price: product.price,
      cost: product.cost,
      stock: product.stock,
      minStock: product.minStock,
      active: product.active,
      departmentId: product.departmentId,
      supplierId: product.supplierId,
      piecesPerUnit: product.piecesPerUnit,
      piecesTracked: product.piecesTracked,
      soldByBox: product.soldByBox,
      unitsPerBox: product.unitsPerBox,
      boxRemainder: product.boxRemainder,
    });
    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "create",
      entity: "product",
      entityId: product.id,
      description: `Producto creado: ${product.name}`,
      after: {
        name: product.name,
        barcode: product.barcode,
        price: product.price,
        cost: product.cost,
        stock: product.stock,
        minStock: product.minStock,
        active: product.active,
        departmentId: product.departmentId,
        supplierId: product.supplierId,
        piecesPerUnit: product.piecesPerUnit,
        piecesTracked: product.piecesTracked,
        soldByBox: product.soldByBox,
        unitsPerBox: product.unitsPerBox,
      },
      ip: getClientIp(request),
    });

    for (const piece of createdPieces) {
      broadcast("product:create", { id: piece.id });
      void logChange(getDeviceId(), "CREATE", "product", piece.id, {
        id: piece.id,
        name: piece.name,
        barcode: piece.barcode,
        // La pieza nace con el N de su caja: las réplicas deben recibirla
        // igual (la cantidad de piezas del producto padre).
        piecesPerUnit: piece.piecesPerUnit,
        pieceOfProductId: product.id,
      });
      void logAudit({
        userId: parseInt(session.user.id, 10),
        userName: session.user.name,
        userRole: session.user.role,
        action: "create",
        entity: "product",
        entityId: piece.id,
        description: `Producto pieza creado automáticamente para la caja: ${product.name}`,
        after: { name: piece.name, barcode: piece.barcode, piecesPerUnit: piece.piecesPerUnit, pieceOfProductId: product.id },
        ip: getClientIp(request),
      });
    }

    return Response.json(product, { status: 201 });
  } catch (error) {
    console.error("Error creating product:", error);
    return Response.json({ error: "Error al crear producto" }, { status: 500 });
  }
}
