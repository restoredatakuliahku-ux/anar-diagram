import {
  createBlankDocument,
  type ConnectorNode,
  type DiagramMode,
  type DiagramNode,
  type FlowForgeDocument,
} from '@/core/model/types';
import {
  createContainerNodeFromDefinition,
  createShapeNodeFromDefinition,
} from '@/engine/shapes/shapeRegistry';
import {
  computeErdEntityHeight,
  createDefaultErdEntityData,
} from '@/engine/domains/erd';

export interface TemplateDefinition {
  id: string;
  nameId: string;
  nameEn: string;
  category: string;
  mode: DiagramMode;
  descriptionId: string;
  descriptionEn: string;
  build: () => FlowForgeDocument;
}

function makeConn(
  id: string,
  fromId: string,
  fromPort: string,
  toId: string,
  toPort: string,
  overrides: Partial<ConnectorNode> = {}
): ConnectorNode {
  return {
    id,
    kind: 'connector',
    parentId: null,
    from: { kind: 'port', shapeId: fromId, portId: fromPort },
    to: { kind: 'port', shapeId: toId, portId: toPort },
    routing: 'orthogonal',
    waypoints: [],
    jumpStyle: 'arc',
    style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'solid' },
    arrowStart: 'none',
    arrowEnd: 'arrow',
    labels: [],
    ...overrides,
  };
}

function wrapTemplate(
  title: string,
  mode: DiagramMode,
  nodes: DiagramNode[]
): FlowForgeDocument {
  const doc = createBlankDocument(title);
  doc.diagramMode = mode;
  doc.pages[0].layers[0].nodes = nodes;
  return doc;
}

export const STARTER_TEMPLATES: TemplateDefinition[] = [
  // 1. Flowchart Dasar
  {
    id: 'flowchart-basic',
    nameId: 'Flowchart Dasar',
    nameEn: 'Basic Flowchart',
    category: 'Flowchart',
    mode: 'flowchart',
    descriptionId: 'Alur persetujuan order dengan cabang Ya/Tidak dan database.',
    descriptionEn: 'Order approval workflow with Yes/No decision and database.',
    build: () => {
      const s1 = createShapeNodeFromDefinition('terminator', 't-start', 150, 160);
      s1.text = { ...s1.text, content: 'Mulai Order' };
      const s2 = createShapeNodeFromDefinition('process', 't-check', 350, 160);
      s2.text = { ...s2.text, content: 'Cek Stok' };
      const s3 = createShapeNodeFromDefinition('decision', 't-dec', 560, 160);
      s3.text = { ...s3.text, content: 'Tersedia?' };
      const s4 = createShapeNodeFromDefinition('process', 't-ship', 780, 160);
      s4.text = { ...s4.text, content: 'Kirim Barang' };
      const s5 = createShapeNodeFromDefinition('database', 't-db', 560, 340);
      s5.text = { ...s5.text, content: 'Backorder DB' };
      return wrapTemplate('Flowchart Order', 'flowchart', [
        s1,
        s2,
        s3,
        s4,
        s5,
        makeConn('c1', 't-start', 'e', 't-check', 'w'),
        makeConn('c2', 't-check', 'e', 't-dec', 'w'),
        makeConn('c3', 't-dec', 'e', 't-ship', 'w', {
          labels: [{ id: 'l1', text: 'Ya', t: 0.5, background: true }],
        }),
        makeConn('c4', 't-dec', 's', 't-db', 'n', {
          labels: [{ id: 'l2', text: 'Tidak', t: 0.5, background: true }],
        }),
      ]);
    },
  },

  // 2. Swimlane Proses Bisnis
  {
    id: 'swimlane-business',
    nameId: 'Swimlane Proses Bisnis',
    nameEn: 'Business Process Swimlane',
    category: 'Business',
    mode: 'flowchart',
    descriptionId: 'Pemisahan peran Pelanggan, Sales, dan Gudang dalam 3 lane.',
    descriptionEn: 'Cross-functional roles across Customer, Sales, and Warehouse.',
    build: () => {
      const lane1 = createContainerNodeFromDefinition('frame', 'lane-1', 480, 130);
      lane1.w = 820;
      lane1.h = 120;
      lane1.x = 70;
      lane1.y = 70;
      lane1.title = 'Pelanggan';
      const lane2 = createContainerNodeFromDefinition('frame', 'lane-2', 480, 260);
      lane2.w = 820;
      lane2.h = 120;
      lane2.x = 70;
      lane2.y = 200;
      lane2.title = 'Tim Sales';
      const lane3 = createContainerNodeFromDefinition('frame', 'lane-3', 480, 390);
      lane3.w = 820;
      lane3.h = 120;
      lane3.x = 70;
      lane3.y = 330;
      lane3.title = 'Gudang & Logistik';

      const n1 = createShapeNodeFromDefinition('terminator', 'n1', 180, 135);
      n1.parentId = 'lane-1';
      n1.text = { ...n1.text, content: 'Kirim Permintaan' };
      const n2 = createShapeNodeFromDefinition('process', 'n2', 400, 265);
      n2.parentId = 'lane-2';
      n2.text = { ...n2.text, content: 'Verifikasi PO' };
      const n3 = createShapeNodeFromDefinition('process', 'n3', 640, 395);
      n3.parentId = 'lane-3';
      n3.text = { ...n3.text, content: 'Packing & Kirim' };
      const n4 = createShapeNodeFromDefinition('terminator', 'n4', 790, 135);
      n4.parentId = 'lane-1';
      n4.text = { ...n4.text, content: 'Terima Barang' };

      return wrapTemplate('Swimlane Proses Bisnis', 'flowchart', [
        lane1,
        lane2,
        lane3,
        n1,
        n2,
        n3,
        n4,
        makeConn('c1', 'n1', 's', 'n2', 'w'),
        makeConn('c2', 'n2', 'e', 'n3', 'n'),
        makeConn('c3', 'n3', 'e', 'n4', 's'),
      ]);
    },
  },

  // 3. ERD E-Commerce
  {
    id: 'erd-ecommerce',
    nameId: 'ERD E-Commerce',
    nameEn: 'E-Commerce ERD',
    category: 'Database',
    mode: 'erd',
    descriptionId: 'Skema relasional users, orders, dan products dengan Crow’s Foot.',
    descriptionEn: 'Relational schema for users, orders, and products with Crow’s Foot.',
    build: () => {
      const users = createShapeNodeFromDefinition('erd-entity', 'e-users', 180, 200);
      const orders = createShapeNodeFromDefinition('erd-entity', 'e-orders', 500, 200);
      const ordersData = createDefaultErdEntityData('orders');
      ordersData.columns = [
        { id: 'c1', name: 'id', dataType: 'UUID', isPk: true },
        { id: 'c2', name: 'user_id', dataType: 'UUID', isFk: true },
        { id: 'c3', name: 'total_cents', dataType: 'BIGINT' },
        { id: 'c4', name: 'status', dataType: 'VARCHAR(32)' },
      ];
      orders.data = ordersData as unknown as Record<string, unknown>;
      orders.text = { ...orders.text, content: 'orders' };
      orders.h = computeErdEntityHeight(ordersData);

      const items = createShapeNodeFromDefinition('erd-entity', 'e-items', 820, 200);
      const itemsData = createDefaultErdEntityData('order_items');
      itemsData.columns = [
        { id: 'c1', name: 'id', dataType: 'UUID', isPk: true },
        { id: 'c2', name: 'order_id', dataType: 'UUID', isFk: true },
        { id: 'c3', name: 'sku', dataType: 'VARCHAR(64)' },
        { id: 'c4', name: 'qty', dataType: 'INT' },
      ];
      items.data = itemsData as unknown as Record<string, unknown>;
      items.text = { ...items.text, content: 'order_items' };
      items.h = computeErdEntityHeight(itemsData);

      return wrapTemplate('ERD E-Commerce', 'erd', [
        users,
        orders,
        items,
        makeConn('r1', 'e-users', 'e', 'e-orders', 'w', {
          arrowStart: 'crow-one',
          arrowEnd: 'crow-many',
          labels: [{ id: 'l1', text: 'places', t: 0.5, background: true }],
        }),
        makeConn('r2', 'e-orders', 'e', 'e-items', 'w', {
          arrowStart: 'crow-one',
          arrowEnd: 'crow-many',
          labels: [{ id: 'l2', text: 'contains', t: 0.5, background: true }],
        }),
      ]);
    },
  },

  // 4. UML Class Diagram
  {
    id: 'uml-class-starter',
    nameId: 'UML Class Diagram',
    nameEn: 'UML Class Diagram',
    category: 'UML',
    mode: 'uml-class',
    descriptionId: 'Interface Repository, Abstract BaseEntity, Class User, dan Enum Status.',
    descriptionEn: 'Repository interface, BaseEntity abstract class, User class, and Status enum.',
    build: () => {
      const pkg = createContainerNodeFromDefinition('uml-package', 'pkg-domain', 480, 260);
      pkg.w = 820;
      pkg.h = 400;
      pkg.x = 70;
      pkg.y = 60;
      pkg.title = 'com.flowforge.domain';

      const iface = createShapeNodeFromDefinition('uml-interface', 'u-repo', 220, 190);
      iface.parentId = 'pkg-domain';
      const base = createShapeNodeFromDefinition('uml-abstract', 'u-base', 500, 170);
      base.parentId = 'pkg-domain';
      const user = createShapeNodeFromDefinition('uml-class', 'u-user', 500, 360);
      user.parentId = 'pkg-domain';
      const en = createShapeNodeFromDefinition('uml-enum', 'u-enum', 760, 360);
      en.parentId = 'pkg-domain';

      return wrapTemplate('UML Class Diagram', 'uml-class', [
        pkg,
        iface,
        base,
        user,
        en,
        makeConn('r1', 'u-user', 'n', 'u-base', 's', {
          arrowStart: 'none',
          arrowEnd: 'uml-inheritance',
        }),
        makeConn('r2', 'u-user', 'w', 'u-repo', 's', {
          arrowStart: 'none',
          arrowEnd: 'uml-inheritance',
          style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'dashed' },
        }),
        makeConn('r3', 'u-user', 'e', 'u-enum', 'w', {
          arrowStart: 'none',
          arrowEnd: 'open',
          labels: [{ id: 'l1', text: '1', t: 0.85, background: true }],
        }),
      ]);
    },
  },

  // 5. UML Sequence Diagram
  {
    id: 'uml-sequence-auth',
    nameId: 'UML Sequence Diagram',
    nameEn: 'UML Sequence Diagram',
    category: 'UML',
    mode: 'uml-sequence',
    descriptionId: 'Alur autentikasi Client → API → Auth Service dengan fragment alt & activation.',
    descriptionEn: 'Authentication flow Client → API → Auth Service with alt fragment & activations.',
    build: () => {
      const frag = createContainerNodeFromDefinition('uml-fragment', 'frag-alt', 460, 310);
      frag.x = 270;
      frag.y = 210;
      frag.w = 420;
      frag.h = 140;
      frag.data = { operator: 'alt', guard: '[token valid]' };

      const c1 = createShapeNodeFromDefinition('uml-actor-lifeline', 'l-client', 180, 220);
      c1.y = 60;
      c1.h = 340;
      c1.text = { ...c1.text, content: 'Client' };
      const c2 = createShapeNodeFromDefinition('uml-lifeline', 'l-api', 420, 220);
      c2.y = 60;
      c2.h = 340;
      c2.text = { ...c2.text, content: ':APIGateway' };
      const c3 = createShapeNodeFromDefinition('uml-lifeline', 'l-auth', 660, 220);
      c3.y = 60;
      c3.h = 340;
      c3.text = { ...c3.text, content: ':AuthService' };

      return wrapTemplate('UML Sequence Auth', 'uml-sequence', [
        frag,
        c1,
        c2,
        c3,
        makeConn('m1', 'l-client', 'e', 'l-api', 'w', {
          routing: 'straight',
          labels: [{ id: 'lm1', text: 'POST /login', t: 0.5, background: true }],
          data: { domain: 'uml-sequence', messageKind: 'sync', orderY: 150 },
        }),
        makeConn('m2', 'l-api', 'e', 'l-auth', 'w', {
          routing: 'straight',
          labels: [{ id: 'lm2', text: 'verifyToken()', t: 0.5, background: true }],
          data: { domain: 'uml-sequence', messageKind: 'sync', orderY: 250 },
        }),
        makeConn('m3', 'l-auth', 'w', 'l-api', 'e', {
          routing: 'straight',
          arrowEnd: 'open',
          style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'dashed' },
          labels: [{ id: 'lm3', text: 'JWT Claims', t: 0.5, background: true }],
          data: { domain: 'uml-sequence', messageKind: 'return', orderY: 310 },
        }),
        makeConn('m4', 'l-api', 'w', 'l-client', 'e', {
          routing: 'straight',
          arrowEnd: 'open',
          style: { stroke: '#64748B', strokeWidth: 1.5, strokeDash: 'dashed' },
          labels: [{ id: 'lm4', text: '200 OK', t: 0.5, background: true }],
          data: { domain: 'uml-sequence', messageKind: 'return', orderY: 350 },
        }),
      ]);
    },
  },

  // 6. Network Topology
  {
    id: 'network-topology',
    nameId: 'Topologi Jaringan',
    nameEn: 'Network Topology',
    category: 'Network',
    mode: 'network',
    descriptionId: 'Internet → Firewall → Core Switch → Subnet Server & Workstation.',
    descriptionEn: 'Internet → Firewall → Core Switch → Server Subnet & Workstations.',
    build: () => {
      const subnet = createContainerNodeFromDefinition('network-subnet', 'sub-prod', 660, 260);
      subnet.x = 490;
      subnet.y = 100;
      subnet.w = 340;
      subnet.h = 300;
      subnet.title = 'VLAN 10 · 10.0.10.0/24';

      const cloud = createShapeNodeFromDefinition('cloud', 'n-inet', 140, 240);
      cloud.text = { ...cloud.text, content: 'Internet' };
      const fw = createShapeNodeFromDefinition('firewall', 'n-fw', 340, 240);
      const sw = createShapeNodeFromDefinition('switch', 'n-sw', 570, 240);
      sw.parentId = 'sub-prod';
      const srv1 = createShapeNodeFromDefinition('server', 'n-srv1', 740, 175);
      srv1.parentId = 'sub-prod';
      srv1.text = { ...srv1.text, content: 'App Server' };
      const srv2 = createShapeNodeFromDefinition('server', 'n-srv2', 740, 315);
      srv2.parentId = 'sub-prod';
      srv2.text = { ...srv2.text, content: 'DB Server' };

      return wrapTemplate('Topologi Jaringan', 'network', [
        subnet,
        cloud,
        fw,
        sw,
        srv1,
        srv2,
        makeConn('nc1', 'n-inet', 'e', 'n-fw', 'w', {
          arrowEnd: 'none',
          labels: [{ id: 'l1', text: '10 Gbps', t: 0.5, background: true }],
        }),
        makeConn('nc2', 'n-fw', 'e', 'n-sw', 'w', { arrowEnd: 'none' }),
        makeConn('nc3', 'n-sw', 'e', 'n-srv1', 'w', { arrowEnd: 'none' }),
        makeConn('nc4', 'n-sw', 'e', 'n-srv2', 'w', { arrowEnd: 'none' }),
      ]);
    },
  },

  // 7. Cloud Architecture (AWS-style)
  {
    id: 'cloud-aws-architecture',
    nameId: 'Arsitektur Cloud (VPC)',
    nameEn: 'Cloud Architecture (VPC)',
    category: 'Cloud',
    mode: 'network',
    descriptionId: 'Arsitektur web multi-tier di dalam VPC: Load Balancer, App Tier, dan DB.',
    descriptionEn: 'Multi-tier web architecture inside VPC: Load Balancer, App Tier, and DB.',
    build: () => {
      const vpc = createContainerNodeFromDefinition('network-subnet', 'vpc-main', 520, 260);
      vpc.x = 180;
      vpc.y = 80;
      vpc.w = 680;
      vpc.h = 340;
      vpc.title = 'Cloud VPC (ap-southeast-1)';

      const lb = createShapeNodeFromDefinition('router', 'c-lb', 280, 240);
      lb.parentId = 'vpc-main';
      lb.text = { ...lb.text, content: 'ALB' };
      const app1 = createShapeNodeFromDefinition('server', 'c-app1', 500, 175);
      app1.parentId = 'vpc-main';
      app1.text = { ...app1.text, content: 'ECS Node 1' };
      const app2 = createShapeNodeFromDefinition('server', 'c-app2', 500, 315);
      app2.parentId = 'vpc-main';
      app2.text = { ...app2.text, content: 'ECS Node 2' };
      const db = createShapeNodeFromDefinition('database', 'c-rds', 740, 245);
      db.parentId = 'vpc-main';
      db.text = { ...db.text, content: 'Primary RDS' };

      return wrapTemplate('Arsitektur Cloud VPC', 'network', [
        vpc,
        lb,
        app1,
        app2,
        db,
        makeConn('ac1', 'c-lb', 'e', 'c-app1', 'w'),
        makeConn('ac2', 'c-lb', 'e', 'c-app2', 'w'),
        makeConn('ac3', 'c-app1', 'e', 'c-rds', 'w'),
        makeConn('ac4', 'c-app2', 'e', 'c-rds', 'w'),
      ]);
    },
  },

  // 8. Org Chart
  {
    id: 'org-chart',
    nameId: 'Struktur Organisasi',
    nameEn: 'Organization Chart',
    category: 'Management',
    mode: 'general',
    descriptionId: 'Hierarki tim eksekutif dan divisi teknik/produk.',
    descriptionEn: 'Executive team hierarchy and engineering/product divisions.',
    build: () => {
      const ceo = createShapeNodeFromDefinition('rounded', 'o-ceo', 480, 100);
      ceo.text = { ...ceo.text, content: 'CEO\nDirektur Utama', fontWeight: 'bold' };
      const cto = createShapeNodeFromDefinition('rounded', 'o-cto', 280, 240);
      cto.text = { ...cto.text, content: 'CTO\nTeknologi' };
      const coo = createShapeNodeFromDefinition('rounded', 'o-coo', 680, 240);
      coo.text = { ...coo.text, content: 'COO\nOperasional' };
      const eng = createShapeNodeFromDefinition('rounded', 'o-eng', 180, 380);
      eng.text = { ...eng.text, content: 'Tim Engineering' };
      const design = createShapeNodeFromDefinition('rounded', 'o-des', 380, 380);
      design.text = { ...design.text, content: 'Tim Produk & UX' };

      return wrapTemplate('Struktur Organisasi', 'general', [
        ceo,
        cto,
        coo,
        eng,
        design,
        makeConn('oc1', 'o-ceo', 's', 'o-cto', 'n', { arrowEnd: 'none' }),
        makeConn('oc2', 'o-ceo', 's', 'o-coo', 'n', { arrowEnd: 'none' }),
        makeConn('oc3', 'o-cto', 's', 'o-eng', 'n', { arrowEnd: 'none' }),
        makeConn('oc4', 'o-cto', 's', 'o-des', 'n', { arrowEnd: 'none' }),
      ]);
    },
  },

  // 9. Mind Map
  {
    id: 'mind-map',
    nameId: 'Mind Map',
    nameEn: 'Mind Map',
    category: 'Brainstorm',
    mode: 'general',
    descriptionId: 'Node pusat dengan cabang lengkung (Bezier) untuk brainstorming.',
    descriptionEn: 'Central topic with curved Bezier branches for brainstorming.',
    build: () => {
      const root = createShapeNodeFromDefinition('ellipse', 'mm-root', 480, 250);
      root.w = 160;
      root.h = 84;
      root.text = { ...root.text, content: 'Roadmap 2027', fontWeight: 'bold' };
      const b1 = createShapeNodeFromDefinition('rounded', 'mm-1', 210, 140);
      b1.text = { ...b1.text, content: 'Performa Engine' };
      const b2 = createShapeNodeFromDefinition('rounded', 'mm-2', 210, 360);
      b2.text = { ...b2.text, content: 'Library UML & ERD' };
      const b3 = createShapeNodeFromDefinition('rounded', 'mm-3', 750, 140);
      b3.text = { ...b3.text, content: 'Ekspor Vektor' };
      const b4 = createShapeNodeFromDefinition('rounded', 'mm-4', 750, 360);
      b4.text = { ...b4.text, content: 'Kolaborasi v2' };

      return wrapTemplate('Mind Map Roadmap', 'general', [
        root,
        b1,
        b2,
        b3,
        b4,
        makeConn('mc1', 'mm-root', 'w', 'mm-1', 'e', { routing: 'curved', arrowEnd: 'none' }),
        makeConn('mc2', 'mm-root', 'w', 'mm-2', 'e', { routing: 'curved', arrowEnd: 'none' }),
        makeConn('mc3', 'mm-root', 'e', 'mm-3', 'w', { routing: 'curved', arrowEnd: 'none' }),
        makeConn('mc4', 'mm-root', 'e', 'mm-4', 'w', { routing: 'curved', arrowEnd: 'none' }),
      ]);
    },
  },

  // 10. Kanban Board
  {
    id: 'kanban-board',
    nameId: 'Papan Kanban',
    nameEn: 'Kanban Board',
    category: 'Management',
    mode: 'general',
    descriptionId: '3 kolom To Do, In Progress, dan Done dengan kartu tugas.',
    descriptionEn: '3-column To Do, In Progress, and Done board with task cards.',
    build: () => {
      const col1 = createContainerNodeFromDefinition('frame', 'k-todo', 200, 250);
      col1.x = 80;
      col1.y = 70;
      col1.w = 240;
      col1.h = 360;
      col1.title = 'To Do';
      const col2 = createContainerNodeFromDefinition('frame', 'k-prog', 460, 250);
      col2.x = 350;
      col2.y = 70;
      col2.w = 240;
      col2.h = 360;
      col2.title = 'In Progress';
      const col3 = createContainerNodeFromDefinition('frame', 'k-done', 720, 250);
      col3.x = 620;
      col3.y = 70;
      col3.w = 240;
      col3.h = 360;
      col3.title = 'Done';

      const card1 = createShapeNodeFromDefinition('rounded', 'kc-1', 200, 160);
      card1.parentId = 'k-todo';
      card1.w = 190;
      card1.text = { ...card1.text, content: 'Audit Aksesibilitas' };
      const card2 = createShapeNodeFromDefinition('rounded', 'kc-2', 470, 160);
      card2.parentId = 'k-prog';
      card2.w = 190;
      card2.text = { ...card2.text, content: 'Pipeline Ekspor PDF' };
      const card3 = createShapeNodeFromDefinition('rounded', 'kc-3', 740, 160);
      card3.parentId = 'k-done';
      card3.w = 190;
      card3.text = { ...card3.text, content: 'Engine Konektor A*' };

      return wrapTemplate('Kanban Sprint', 'general', [
        col1,
        col2,
        col3,
        card1,
        card2,
        card3,
      ]);
    },
  },

  // 11. UML 2.5 Activity Diagram — Alur Pemrosesan Pesanan
  {
    id: 'uml-activity-order',
    nameId: 'UML Activity Diagram (Pesanan)',
    nameEn: 'UML Activity Diagram (Order)',
    category: 'UML',
    mode: 'uml-activity',
    descriptionId:
      'Alur aktivitas standar UML 2.5 lengkap dengan Initial, Decision, Fork/Join paralel, Send Signal, dan Activity Final.',
    descriptionEn:
      'Standard UML 2.5 activity workflow with Initial, Decision, parallel Fork/Join bars, Send Signal, and Activity Final.',
    build: () => {
      const start = createShapeNodeFromDefinition('act-initial', 'act-start', 440, 80);
      const recv = createShapeNodeFromDefinition('act-action', 'act-recv', 440, 170);
      recv.text = { ...recv.text, content: 'Terima Pesanan' };
      const dec = createShapeNodeFromDefinition('act-decision', 'act-dec', 440, 265);
      const fork = createShapeNodeFromDefinition('act-fork-h', 'act-fork', 440, 350);
      const bill = createShapeNodeFromDefinition('act-action', 'act-bill', 310, 435);
      bill.text = { ...bill.text, content: 'Proses Pembayaran' };
      const ship = createShapeNodeFromDefinition('act-action', 'act-ship', 570, 435);
      ship.text = { ...ship.text, content: 'Siapkan Pengiriman' };
      const join = createShapeNodeFromDefinition('act-fork-h', 'act-join', 440, 520);
      const notify = createShapeNodeFromDefinition('act-send-signal', 'act-sig', 440, 600);
      notify.text = { ...notify.text, content: 'Kirim Resi' };
      const end = createShapeNodeFromDefinition('act-final', 'act-end', 440, 685);
      const reject = createShapeNodeFromDefinition('act-flow-final', 'act-rej', 640, 265);

      return wrapTemplate('UML Activity Diagram', 'uml-activity', [
        start,
        recv,
        dec,
        fork,
        bill,
        ship,
        join,
        notify,
        end,
        reject,
        makeConn('ac1', 'act-start', 's', 'act-recv', 'n'),
        makeConn('ac2', 'act-recv', 's', 'act-dec', 'n'),
        makeConn('ac3', 'act-dec', 's', 'act-fork', 'n', {
          labels: [{ id: 'al1', text: '[Valid]', t: 0.5, background: true }],
        }),
        makeConn('ac4', 'act-dec', 'e', 'act-rej', 'w', {
          labels: [{ id: 'al2', text: '[Invalid]', t: 0.5, background: true }],
        }),
        makeConn('ac5', 'act-fork', 's1', 'act-bill', 'n'),
        makeConn('ac6', 'act-fork', 's2', 'act-ship', 'n'),
        makeConn('ac7', 'act-bill', 's', 'act-join', 'n1'),
        makeConn('ac8', 'act-ship', 's', 'act-join', 'n2'),
        makeConn('ac9', 'act-join', 's', 'act-sig', 'n'),
        makeConn('ac10', 'act-sig', 's', 'act-end', 'n'),
      ]);
    },
  },
];
