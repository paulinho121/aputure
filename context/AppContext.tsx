import React, { createContext, useContext, useState, ReactNode, useEffect } from 'react';
import { Brand, Client, OrderStatus, Part, ServiceOrder, User, Settings, ServiceOrderItem, PurchaseOrder } from '../types';
import { supabase } from '../lib/supabase';

interface AppContextType {
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;

  parts: Part[];
  addPart: (part: Part) => Promise<void>;
  bulkAddParts: (parts: Partial<Part>[]) => Promise<void>;
  bulkUpdateQuantities: (updates: {
    code: string,
    quantity: number,
    name?: string,
    price?: number,
    brandId?: string,
    manufacturer?: string
  }[]) => Promise<{ success: number, created: number, errors: string[] }>;
  updatePart: (part: Part) => Promise<void>;
  refreshParts: () => Promise<void>;
  bulkDeleteParts: (partIds: string[]) => Promise<void>;
  bulkUpdateParts: (updates: { id: string; changes: Partial<Part> }[]) => Promise<void>;

  brands: Brand[];
  addBrand: (name: string, logoUrl?: string) => Promise<Brand | null>;
  refreshBrands: () => Promise<void>;

  clients: Client[];
  addClient: (client: Client) => void;
  updateClient: (client: Client) => void;

  orders: ServiceOrder[];
  addOrder: (order: ServiceOrder) => Promise<void>;
  updateOrder: (order: ServiceOrder) => Promise<void>;
  deleteOrder: (orderId: string) => Promise<void>;
  purchaseOrders: PurchaseOrder[];
  addPurchaseOrder: (order: PurchaseOrder) => Promise<void>;
  updatePurchaseOrder: (order: PurchaseOrder) => Promise<void>;
  deletePurchaseOrder: (orderId: string) => Promise<void>;
  deletePart: (partId: string) => Promise<void>;
  settings: Settings | null;
  updateSettings: (settings: Partial<Settings>) => Promise<void>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [parts, setParts] = useState<Part[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    const initializeAuth = async () => {
      console.log('[DEBUG] initializeAuth starting...');
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) {
          console.error('[DEBUG] initializeAuth Error:', error);
        } else if (session?.user) {
          console.log('[DEBUG] initializeAuth: Session found:', session.user.id);
          setUser({
            id: session.user.id,
            name: session.user.user_metadata.name || 'Usuário',
            email: session.user.email || '',
            role: 'admin',
            is_master: false
          });
          fetchProfileInfo(session.user.id);
        }
      } catch (err) {
        console.error('[DEBUG] initializeAuth Fatal:', err);
      }
    };

    initializeAuth();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.log('[DEBUG] onAuthStateChange event:', event, session?.user?.id);
      if (session?.user) {
        setUser({
          id: session.user.id,
          name: session.user.user_metadata.name || 'Usuário',
          email: session.user.email || '',
          role: 'admin',
          is_master: false
        });
        fetchProfileInfo(session.user.id);
      } else {
        setUser(null);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const fetchProfileInfo = async (userId: string) => {
    try {
      console.log('[DEBUG] fetchProfileInfo checking master status for:', userId);
      const { data, error } = await supabase.from('profiles').select('is_master').eq('id', userId).maybeSingle();
      if (data) {
        console.log('[DEBUG] fetchProfileInfo result:', data);
        setUser(prev => prev ? { ...prev, is_master: data.is_master || false } : null);
      }
    } catch (err) {
      console.error('[DEBUG] fetchProfileInfo fatal error:', err);
    }
  };

  // Fetch data only when user is available
  useEffect(() => {
    if (user) {
      console.log('[DEBUG] User detected, fetching data...');
      fetchEverything();
    }
  }, [user?.id]);

  const fetchUser = async () => {
    console.log('[DEBUG] fetchUser starting...');
    try {
      const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
      if (authError) {
        console.error('[DEBUG] fetchUser: Auth error:', authError);
        return;
      }

      if (authUser) {
        console.log('[DEBUG] fetchUser: Found user:', authUser.id);
        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('is_master')
          .eq('id', authUser.id)
          .maybeSingle();

        if (profileError) console.error('[DEBUG] fetchUser: Profile error:', profileError);

        setUser({
          id: authUser.id,
          name: authUser.user_metadata.name || 'Usuário',
          email: authUser.email || '',
          role: 'admin',
          is_master: profile?.is_master || false
        });
      }
    } catch (err) {
      console.error('[DEBUG] fetchUser: Fatal error:', err);
    }
    console.log('[DEBUG] fetchUser finished');
  };

  const fetchSettings = async () => {
    try {
      const { data, error } = await supabase
        .from('settings')
        .select('*')
        .eq('id', 'global')
        .maybeSingle();

      if (error) throw error;
      if (data) {
        setSettings({
          id: data.id,
          techName: data.tech_name,
          techEmail: data.tech_email,
          techPhone: data.tech_phone
        });
      }
    } catch (err) {
      console.error('Error fetching settings:', err);
    }
  };

  const updateSettings = async (updates: Partial<Settings>) => {
    try {
      const { error } = await supabase
        .from('settings')
        .update({
          tech_name: updates.techName,
          tech_email: updates.techEmail,
          tech_phone: updates.techPhone,
          updated_at: new Date().toISOString()
        })
        .eq('id', 'global');

      if (error) throw error;
      await fetchSettings();
    } catch (err) {
      console.error('Error updating settings:', err);
      throw err;
    }
  };

  const fetchEverything = async () => {
    await Promise.all([
      fetchUser(),
      fetchParts(),
      fetchClients(),
      fetchOrders(),
      fetchPurchaseOrders(),
      fetchBrands(),
      fetchSettings()
    ]);
  };

  const fetchParts = async () => {
    try {
      console.log('[DEBUG] Starting fetchParts...');
      const { data, error } = await supabase
        .from('parts')
        .select(`
  *,
  brands(
    id,
    name,
    logo_url
  )
    `);

      if (error) {
        console.error('[DEBUG] Error fetching parts:', error);
        return;
      }

      const mappedParts: Part[] = data.map(p => ({
        id: p.id,
        name: p.name || 'Sem nome',
        code: p.code || 'S/C',
        brandId: p.brand_id,
        category: p.category || 'Geral',
        quantity: Number(p.quantity || 0),
        minStock: Number(p.min_stock || 0),
        price: Number(p.price || 0),
        location: p.location || '',
        imageUrl: p.image_url || 'https://picsum.photos/200',
        manufacturer: p.brands?.name || p.manufacturer || 'Aputure',
        unitsPerPackage: Number(p.units_per_package || 1)
      }));

      mappedParts.sort((a, b) => a.name.localeCompare(b.name));
      setParts(mappedParts);
    } catch (err) {
      console.error('[DEBUG] Fatal error in fetchParts:', err);
    }
  };

  const fetchBrands = async () => {
    try {
      const { data, error } = await supabase
        .from('brands')
        .select('*')
        .order('name');

      if (error) {
        console.error('Error fetching brands:', error);
        return;
      }

      if (data) {
        setBrands(data.map(b => ({
          id: b.id,
          name: b.name,
          logoUrl: b.logo_url
        })));
      }
    } catch (err) {
      console.error('Unexpected error fetching brands:', err);
    }
  };

  const addBrand = async (name: string, logoUrl?: string) => {
    const { data, error } = await supabase
      .from('brands')
      .insert({ name, logo_url: logoUrl })
      .select()
      .single();

    if (error) {
      console.error('Error adding brand:', error);
      alert('Erro ao adicionar marca: ' + error.message);
      return null;
    }

    await fetchBrands();
    return data as Brand;
  };

  const fetchClients = async () => {
    try {
      const { data, error } = await supabase
        .from('clients')
        .select('*')
        .order('name');

      if (error) {
        console.error('Error fetching clients:', error);
        return;
      }

      if (data) {
        const mappedClients: Client[] = data.map(c => ({
          id: c.id,
          name: c.name,
          document: c.document,
          email: c.email || '',
          phone: c.phone || '',
          address: c.address || '',
          zipCode: c.zip_code,
          street: c.street,
          number: c.number,
          complement: c.complement,
          neighborhood: c.neighborhood,
          city: c.city,
          state: c.state,
          notes: c.notes
        }));
        setClients(mappedClients);
      }
    } catch (err) {
      console.error('Unexpected error fetching clients:', err);
    }
  };

  const fetchPurchaseOrders = async () => {
    try {
      const { data: ordersData, error: ordersError } = await supabase
        .from('purchase_orders')
        .select('*')
        .order('created_at', { ascending: false });

      if (ordersError) {
        console.error('Error fetching purchase orders:', ordersError);
        return;
      }

      if (ordersData) {
        const { data: itemsData, error: itemsError } = await supabase
          .from('purchase_order_items')
          .select('*');

        if (itemsError) {
          console.error('Error fetching purchase order items:', itemsError);
        }

        const mappedOrders: PurchaseOrder[] = ordersData.map(o => {
          const orderItems = itemsData?.filter(item => item.purchase_order_id === o.id) || [];

          return {
            id: o.id,
            clientId: o.client_id,
            entryDate: o.entry_date,
            status: o.status,
            items: orderItems.map(item => ({
              partId: item.part_id,
              quantity: item.quantity,
              unitPrice: parseFloat(item.unit_price)
            })),
            totalAmount: parseFloat(o.total_amount) || 0,
            paymentMethod: o.payment_method,
            paymentProofUrl: o.payment_proof_url,
            invoiceNumber: o.invoice_number,
            stockDeducted: o.stock_deducted || false,
            discountPercentage: parseFloat(o.discount_percentage) || 0,
            shippingCost: parseFloat(o.shipping_cost) || 0,
            shippingType: o.shipping_type
          };
        });

        setPurchaseOrders(mappedOrders);
      }
    } catch (err) {
      console.error('Unexpected error fetching purchase orders:', err);
    }
  };

  const fetchOrders = async () => {
    try {
      const { data: ordersData, error: ordersError } = await supabase
        .from('service_orders')
        .select('*')
        .order('created_at', { ascending: false });

      if (ordersError) {
        console.error('Error fetching orders:', ordersError);
        return;
      }

      if (ordersData) {
        // Fetch items for all orders
        const { data: itemsData, error: itemsError } = await supabase
          .from('service_order_items')
          .select('*');

        if (itemsError) {
          console.error('Error fetching order items:', itemsError);
        }

        const mappedOrders: ServiceOrder[] = ordersData.map(o => {
          const orderItems = itemsData?.filter(item => item.service_order_id === o.id) || [];

          return {
            id: o.id,
            clientId: o.client_id,
            model: o.model,
            serialNumber: o.serial_number || '',
            condition: o.condition || '',
            faultDescription: o.fault_description || '',
            accessories: o.accessories || [],
            entryDate: o.entry_date,
            status: o.status as OrderStatus,
            serviceType: o.service_type as 'Paid' | 'Warranty',
            items: orderItems.map(item => ({
              partId: item.part_id,
              quantity: item.quantity,
              unitPrice: parseFloat(item.unit_price)
            })),
            laborCost: parseFloat(o.labor_cost) || 0,
            laborDescription: o.labor_description || '',
            shippingMethod: o.shipping_method,
            shippingCost: parseFloat(o.shipping_cost) || 0,
            discount: parseFloat(o.discount) || 0,
            paymentMethod: o.payment_method,
            paymentProofUrl: o.payment_proof_url,
            invoiceNumber: o.invoice_number,
            technicalReport: o.technical_report || '',
            stockDeducted: o.stock_deducted || false,
            trackingToken: o.tracking_token,
            photos: o.photos || []
          };
        });

        setOrders(mappedOrders);
      }
    } catch (err) {
      console.error('Unexpected error fetching orders:', err);
    }
  };

  const login = async (email: string, password: string) => {
    console.log('[DEBUG] login: starting for', email);
    try {
      // Very simple login without race or nested awaits
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });

      if (error) {
        console.error('[DEBUG] login: Supabase auth error', error);
        throw error;
      }

      console.log('[DEBUG] login: auth successful, user ID:', data.user?.id);

      if (data.user) {
        setUser({
          id: data.user.id,
          name: data.user.user_metadata.name || 'Usuário',
          email: data.user.email || '',
          role: 'admin',
          is_master: false
        });
        console.log('[DEBUG] login: flow finished');
      }
    } catch (err) {
      console.error('[DEBUG] login: unexpected error', err);
      throw err;
    }
  };

  const logout = async () => {
    await supabase.auth.signOut();
    setUser(null);
  };

  const addPart = async (part: Part) => {
    // Optimistic update
    setParts([...parts, part]);

    // Save to DB - Try with new schema first
    let { error } = await supabase.from('parts').insert({
      name: part.name,
      code: part.code,
      category: part.category,
      quantity: part.quantity,
      min_stock: part.minStock,
      price: part.price,
      location: part.location,
      image_url: part.imageUrl,
      manufacturer: part.manufacturer,
      brand_id: part.brandId,
      units_per_package: part.unitsPerPackage || 1
    });

    // Fallback: If columns don't exist, try plain insert (old schema)
    if (error && (error.message.includes('column "manufacturer" does not exist') || error.message.includes('column "units_per_package" does not exist'))) {
      console.warn('[DEBUG] New columns missing in "parts", retrying simple insert...');
      const { error: fallbackError } = await supabase.from('parts').insert({
        name: part.name,
        code: part.code,
        category: part.category,
        quantity: part.quantity,
        min_stock: part.minStock,
        price: part.price,
        location: part.location,
        image_url: part.imageUrl
      });
      error = fallbackError;
    }

    if (error) {
      console.error('Error adding part:', error);
      alert('Erro ao salvar peça no banco de dados: ' + error.message);
      // Revert optimistic update
      setParts(parts.filter(p => p.id !== part.id));
    } else {
      await fetchParts(); // Refresh to get the real ID from DB
    }
  };

  const bulkAddParts = async (newParts: Partial<Part>[]) => {
    const partsToInsert = newParts.map(p => ({
      name: p.name,
      code: p.code,
      category: p.category,
      quantity: p.quantity,
      min_stock: p.minStock,
      price: p.price,
      location: p.location,
      image_url: p.imageUrl,
      manufacturer: p.manufacturer,
      brand_id: p.brandId,
      units_per_package: p.unitsPerPackage || 1
    }));

    const { error } = await supabase.from('parts').insert(partsToInsert);

    if (error) {
      console.error('Error in bulk insert:', error);
      throw error;
    }

    await fetchParts();
  };

  const bulkUpdateQuantities = async (updates: {
    code: string,
    quantity: number,
    name?: string,
    price?: number,
    brandId?: string,
    manufacturer?: string
  }[]) => {
    const errors: string[] = [];
    let successCount = 0;
    let createdCount = 0;

    for (const update of updates) {
      try {
        // Find current quantity - using remote to be safe
        const { data: part, error: fetchError } = await supabase
          .from('parts')
          .select('id, quantity, name')
          .eq('code', update.code)
          .maybeSingle();

        if (fetchError) throw fetchError;

        if (!part) {
          // Auto-registration
          const { error: insertError } = await supabase
            .from('parts')
            .insert({
              name: update.name || 'Novo item (XML)',
              code: update.code,
              quantity: update.quantity,
              price: update.price || 0,
              brand_id: update.brandId,
              manufacturer: update.manufacturer,
              category: 'Importado (XML)',
              min_stock: 5
            });

          if (insertError) throw insertError;
          createdCount++;
          successCount++;
          continue;
        }

        const newQuantity = (part.quantity || 0) + update.quantity;

        const { error: updateError } = await supabase
          .from('parts')
          .update({ quantity: newQuantity })
          .eq('id', part.id);

        if (updateError) throw updateError;
        successCount++;

      } catch (err: any) {
        console.error(`Error processing part ${update.code}: `, err);
        errors.push(`Erro em ${update.code}: ${err.message} `);
      }
    }

    await fetchParts();
    return { success: successCount, created: createdCount, errors };
  };

  const updatePart = async (updatedPart: Part) => {
    // Optimistic update
    setParts(parts.map(p => p.id === updatedPart.id ? updatedPart : p));

    const { error } = await supabase.from('parts').update({
      name: updatedPart.name,
      code: updatedPart.code,
      category: updatedPart.category,
      quantity: updatedPart.quantity,
      min_stock: updatedPart.minStock,
      price: updatedPart.price,
      location: updatedPart.location,
      image_url: updatedPart.imageUrl,
      manufacturer: updatedPart.manufacturer,
      brand_id: updatedPart.brandId,
      units_per_package: updatedPart.unitsPerPackage
    }).eq('id', updatedPart.id);

    if (error) {
      console.error('Error updating part:', error);
      alert('Erro ao atualizar peça: ' + error.message);
      // Refresh to ensure local state matches DB
      await fetchParts();
    }
  };

  const addClient = async (client: Client) => {
    try {
      // Insert into database
      const { data, error } = await supabase
        .from('clients')
        .insert({
          name: client.name,
          document: client.document,
          email: client.email,
          phone: client.phone,
          address: client.address,
          zip_code: client.zipCode,
          street: client.street,
          number: client.number,
          complement: client.complement,
          neighborhood: client.neighborhood,
          city: client.city,
          state: client.state,
          notes: client.notes
        })
        .select()
        .single();

      if (error) {
        console.error('Error adding client:', error);
        alert('Erro ao salvar cliente: ' + error.message);
        return;
      }

      // Refresh clients list
      await fetchClients();
    } catch (err) {
      console.error('Unexpected error adding client:', err);
      alert('Erro inesperado ao salvar cliente');
    }
  };

  const updateClient = async (updatedClient: Client) => {
    try {
      const { error } = await supabase
        .from('clients')
        .update({
          name: updatedClient.name,
          document: updatedClient.document,
          email: updatedClient.email,
          phone: updatedClient.phone,
          address: updatedClient.address,
          zip_code: updatedClient.zipCode,
          street: updatedClient.street,
          number: updatedClient.number,
          complement: updatedClient.complement,
          neighborhood: updatedClient.neighborhood,
          city: updatedClient.city,
          state: updatedClient.state,
          notes: updatedClient.notes
        })
        .eq('id', updatedClient.id);

      if (error) {
        console.error('Error updating client:', error);
        alert('Erro ao atualizar cliente: ' + error.message);
        return;
      }

      await fetchClients();
    } catch (err) {
      console.error('Unexpected error updating client:', err);
      alert('Erro inesperado ao atualizar cliente');
    }
  };

  const ensurePartsExist = async (items: ServiceOrderItem[]) => {
    for (const item of items) {
      try {
        const { data: exists } = await supabase.from('parts').select('id').eq('id', item.partId).maybeSingle();

        if (!exists) {
          console.log(`[DEBUG] Part ${item.partId} not found in 'parts' table.Attempting auto - migration...`);
          const partToMigrate = parts.find(p => p.id === item.partId);

          if (partToMigrate) {
            // Try inserting with all columns (new schema)
            let { error: migError } = await supabase.from('parts').insert({
              id: partToMigrate.id,
              name: partToMigrate.name,
              code: partToMigrate.code,
              category: partToMigrate.category,
              quantity: partToMigrate.quantity,
              min_stock: partToMigrate.minStock,
              price: partToMigrate.price,
              location: partToMigrate.location,
              image_url: partToMigrate.imageUrl,
              manufacturer: partToMigrate.manufacturer || 'Aputure',
              units_per_package: partToMigrate.unitsPerPackage || 1
            });

            // FALLBACK: If columns don't exist, try plain insert (old schema)
            if (migError && (migError.message.includes('column "manufacturer" does not exist') || migError.message.includes('column "units_per_package" does not exist'))) {
              console.log(`[DEBUG] New columns missing in 'parts', retrying simple migration for ${partToMigrate.name}`);
              const { error: fallbackError } = await supabase.from('parts').insert({
                id: partToMigrate.id,
                name: partToMigrate.name,
                code: partToMigrate.code,
                category: partToMigrate.category,
                quantity: partToMigrate.quantity,
                min_stock: partToMigrate.minStock,
                price: partToMigrate.price,
                location: partToMigrate.location,
                image_url: partToMigrate.imageUrl
              });
              migError = fallbackError;
            }

            if (migError) {
              console.error(`[DEBUG] Auto - migration failed for ${partToMigrate.name}: `, migError);
            } else {
              console.log(`[DEBUG] Auto - migration successful for ${partToMigrate.name}`);
            }
          }
        }
      } catch (err) {
        console.error('[DEBUG] Error checking/migrating part:', err);
      }
    }
  };

  const addOrder = async (order: ServiceOrder) => {
    try {
      // Insert order into database
      const { error: orderError } = await supabase
        .from('service_orders')
        .insert({
          id: order.id,
          client_id: order.clientId,
          model: order.model,
          serial_number: order.serialNumber,
          condition: order.condition,
          fault_description: order.faultDescription,
          accessories: order.accessories,
          entry_date: order.entryDate,
          status: order.status,
          labor_cost: order.laborCost,
          labor_description: order.laborDescription,
          service_type: order.serviceType,
          shipping_method: order.shippingMethod,
          shipping_cost: order.shippingCost,
          discount: order.discount,
          payment_method: order.paymentMethod,
          payment_proof_url: order.paymentProofUrl,
          invoice_number: order.invoiceNumber,
          technical_report: order.technicalReport,
          stock_deducted: order.stockDeducted || false,
          tracking_token: order.trackingToken,
          photos: order.photos
        });

      if (orderError) {
        console.error('Error adding order:', orderError);
        alert('Erro ao salvar ordem de serviço: ' + orderError.message);
        return;
      }

      // Insert order items if any
      if (order.items && order.items.length > 0) {
        // Ensure parts exist in main table first
        await ensurePartsExist(order.items);

        const itemsToInsert = order.items.map(item => ({
          service_order_id: order.id,
          part_id: item.partId,
          quantity: item.quantity,
          unit_price: item.unitPrice
        }));

        const { error: itemsError } = await supabase
          .from('service_order_items')
          .insert(itemsToInsert);

        if (itemsError) {
          console.error('Error adding order items:', itemsError);
          alert('Erro ao inserir itens no orçamento: ' + itemsError.message);
        }
      }

      // Refresh orders list
      await fetchOrders();
    } catch (err) {
      console.error('Unexpected error adding order:', err);
      alert('Erro inesperado ao salvar ordem de serviço');
    }
  };

  const updateOrder = async (updatedOrder: ServiceOrder) => {
    try {
      // Find the current state of the order to detect status change
      const oldOrder = orders.find(o => o.id === updatedOrder.id);

      // Smart Stock Management:
      // If moving to an 'Active' status and stock hasn't been deducted yet
      const activeStatuses: string[] = [
        OrderStatus.IN_REPAIR,
        OrderStatus.COMPLETED,
        OrderStatus.DELIVERED,
        OrderStatus.WAITING_PARTS
      ];

      if (activeStatuses.includes(updatedOrder.status) && !oldOrder?.stockDeducted) {
        console.log(`[DEBUG] Order ${updatedOrder.id} approved! Deducting stock...`);

        for (const item of updatedOrder.items) {
          const part = parts.find(p => p.id === item.partId);
          if (part) {
            const newQty = (part.quantity || 0) - item.quantity;
            await supabase.from('parts').update({ quantity: newQty }).eq('id', part.id);
            console.log(`[DEBUG] Stock updated for ${part.name}: ${part.quantity} -> ${newQty} `);
          }
        }

        updatedOrder.stockDeducted = true;
      }

      // Update order in database
      const { error: orderError } = await supabase
        .from('service_orders')
        .update({
          client_id: updatedOrder.clientId,
          model: updatedOrder.model,
          serial_number: updatedOrder.serialNumber,
          condition: updatedOrder.condition,
          fault_description: updatedOrder.faultDescription,
          accessories: updatedOrder.accessories,
          status: updatedOrder.status,
          labor_cost: updatedOrder.laborCost,
          labor_description: updatedOrder.laborDescription,
          service_type: updatedOrder.serviceType,
          shipping_method: updatedOrder.shippingMethod,
          shipping_cost: updatedOrder.shippingCost,
          discount: updatedOrder.discount,
          payment_method: updatedOrder.paymentMethod,
          payment_proof_url: updatedOrder.paymentProofUrl,
          invoice_number: updatedOrder.invoiceNumber,
          technical_report: updatedOrder.technicalReport,
          stock_deducted: updatedOrder.stockDeducted || false,
          tracking_token: updatedOrder.trackingToken,
          photos: updatedOrder.photos
        })
        .eq('id', updatedOrder.id);

      if (orderError) {
        console.error('Error updating order:', orderError);
        alert('Erro ao atualizar ordem de serviço: ' + orderError.message);
        return;
      }

      // Delete existing items and re-insert
      const { error: deleteError } = await supabase
        .from('service_order_items')
        .delete()
        .eq('service_order_id', updatedOrder.id);

      if (deleteError) {
        console.error('Error deleting old items:', deleteError);
        alert('Erro ao limpar itens antigos: ' + deleteError.message);
        return;
      }

      if (updatedOrder.items && updatedOrder.items.length > 0) {
        // AUTO-MIGRATION SAFETY NET:
        // Ensure all part IDs exist in the main 'parts' table before linking them
        await ensurePartsExist(updatedOrder.items);

        const itemsToInsert = updatedOrder.items.map(item => ({
          service_order_id: updatedOrder.id,
          part_id: item.partId,
          quantity: item.quantity,
          unit_price: item.unitPrice
        }));

        const { error: itemsError } = await supabase
          .from('service_order_items')
          .insert(itemsToInsert);

        if (itemsError) {
          console.error('Error updating order items:', itemsError);
          alert('Erro ao inserir novos itens no orçamento. Por favor, certifique-se de que a unificação das tabelas de estoque foi realizada na aba Manutenção. Erro: ' + itemsError.message);
        }
      }

      // Refresh orders list
      await fetchOrders();
    } catch (err: any) {
      console.error('Unexpected error updating order:', err);
      alert('Erro inesperado ao atualizar ordem de serviço: ' + (err.message || String(err)));
    }
  };

  const addPurchaseOrder = async (order: PurchaseOrder) => {
    try {
      const { error: orderError } = await supabase
        .from('purchase_orders')
        .insert({
          id: order.id,
          client_id: order.clientId,
          entry_date: order.entryDate,
          status: order.status,
          total_amount: order.totalAmount,
          payment_method: order.paymentMethod,
          payment_proof_url: order.paymentProofUrl,
          invoice_number: order.invoiceNumber,
          stock_deducted: order.stockDeducted || false,
          discount_percentage: order.discountPercentage,
          shipping_cost: order.shippingCost,
          shipping_type: order.shippingType
        });

      if (orderError) throw orderError;

      if (order.items && order.items.length > 0) {
        await ensurePartsExist(order.items);
        const itemsToInsert = order.items.map(item => ({
          purchase_order_id: order.id,
          part_id: item.partId,
          quantity: item.quantity,
          unit_price: item.unitPrice
        }));

        const { error: itemsError } = await supabase
          .from('purchase_order_items')
          .insert(itemsToInsert);

        if (itemsError) throw itemsError;
      }

      await fetchPurchaseOrders();
    } catch (err: any) {
      console.error('Error adding purchase order:', err);
      alert('Erro ao salvar ordem de compra: ' + err.message);
    }
  };

  const updatePurchaseOrder = async (updatedOrder: PurchaseOrder) => {
    try {
      const oldOrder = purchaseOrders.find(o => o.id === updatedOrder.id);

      // If status is "Pago" or "Entregue" and stock not deducted, deduct now
      if ((updatedOrder.status === 'Pago' || updatedOrder.status === 'Entregue') && !oldOrder?.stockDeducted) {
        for (const item of updatedOrder.items) {
          const part = parts.find(p => p.id === item.partId);
          if (part) {
            const newQty = (part.quantity || 0) - item.quantity;
            await supabase.from('parts').update({ quantity: newQty }).eq('id', part.id);
          }
        }
        updatedOrder.stockDeducted = true;
      }

      const { error: orderError } = await supabase
        .from('purchase_orders')
        .update({
          client_id: updatedOrder.clientId,
          status: updatedOrder.status,
          total_amount: updatedOrder.totalAmount,
          payment_method: updatedOrder.paymentMethod,
          payment_proof_url: updatedOrder.paymentProofUrl,
          invoice_number: updatedOrder.invoiceNumber,
          stock_deducted: updatedOrder.stockDeducted,
          discount_percentage: updatedOrder.discountPercentage,
          shipping_cost: updatedOrder.shippingCost,
          shipping_type: updatedOrder.shippingType
        })
        .eq('id', updatedOrder.id);

      if (orderError) throw orderError;

      const { error: deleteError } = await supabase
        .from('purchase_order_items')
        .delete()
        .eq('purchase_order_id', updatedOrder.id);

      if (deleteError) throw deleteError;

      if (updatedOrder.items && updatedOrder.items.length > 0) {
        await ensurePartsExist(updatedOrder.items);
        const itemsToInsert = updatedOrder.items.map(item => ({
          purchase_order_id: updatedOrder.id,
          part_id: item.partId,
          quantity: item.quantity,
          unit_price: item.unitPrice
        }));

        const { error: itemsError } = await supabase
            .from('purchase_order_items')
            .insert(itemsToInsert);
        
        if (itemsError) throw itemsError;
      }

      await fetchPurchaseOrders();
    } catch (err: any) {
      console.error('Error updating purchase order:', err);
      alert('Erro ao atualizar ordem de compra: ' + err.message);
    }
  };

  const deletePurchaseOrder = async (orderId: string) => {
    try {
      const { error } = await supabase.from('purchase_orders').delete().eq('id', orderId);
      if (error) throw error;
      setPurchaseOrders(purchaseOrders.filter(o => o.id !== orderId));
    } catch (err: any) {
      console.error('Error deleting purchase order:', err);
      alert('Erro ao excluir ordem de compra: ' + err.message);
    }
  };

  const deletePart = async (partId: string) => {
    try {
      const { error } = await supabase.from('parts').delete().eq('id', partId);
      if (error) throw error;
      setParts(parts.filter(p => p.id !== partId));
    } catch (err: any) {
      console.error('Error deleting part:', err);
      alert('Erro ao excluir peça: ' + err.message);
    }
  };

  const bulkDeleteParts = async (partIds: string[]) => {
    try {
      const { error } = await supabase.from('parts').delete().in('id', partIds);
      if (error) throw error;
      setParts(prev => prev.filter(p => !partIds.includes(p.id)));
    } catch (err: any) {
      console.error('Error bulk deleting parts:', err);
      alert('Erro ao excluir peças em massa: ' + err.message);
      throw err;
    }
  };

  const bulkUpdateParts = async (updates: { id: string; changes: Partial<Part> }[]) => {
    try {
      const results = await Promise.all(updates.map(({ id, changes }) => {
        const dbChanges: Record<string, any> = {};
        if (changes.category !== undefined) dbChanges.category = changes.category;
        if (changes.location !== undefined) dbChanges.location = changes.location;
        if (changes.minStock !== undefined) dbChanges.min_stock = changes.minStock;
        if (changes.price !== undefined) dbChanges.price = changes.price;
        if (changes.brandId !== undefined) dbChanges.brand_id = changes.brandId;
        if (changes.manufacturer !== undefined) dbChanges.manufacturer = changes.manufacturer;
        return supabase.from('parts').update(dbChanges).eq('id', id);
      }));

      const failed = results.filter(r => r.error);
      if (failed.length > 0) {
        console.error('Errors in bulk update:', failed.map(f => f.error));
        throw new Error(`${failed.length} de ${updates.length} peça(s) não puderam ser atualizadas`);
      }

      await fetchParts();
    } catch (err: any) {
      console.error('Error bulk updating parts:', err);
      alert('Erro ao atualizar peças em massa: ' + err.message);
      throw err;
    }
  };

  const deleteOrder = async (orderId: string) => {
    try {
      // Delete order items first (though cascade might handle it)
      const { error: itemsError } = await supabase
        .from('service_order_items')
        .delete()
        .eq('service_order_id', orderId);

      if (itemsError) {
        console.error('Error deleting order items:', itemsError);
        alert('Erro ao excluir itens da ordem: ' + itemsError.message);
        return;
      }

      // Delete the order
      const { error: orderError } = await supabase
        .from('service_orders')
        .delete()
        .eq('id', orderId);

      if (orderError) {
        console.error('Error deleting order:', orderError);
        alert('Erro ao excluir ordem de serviço: ' + orderError.message);
        return;
      }

      // Update local state
      setOrders(orders.filter(o => o.id !== orderId));
    } catch (err) {
      console.error('Unexpected error deleting order:', err);
      alert('Erro inesperado ao excluir ordem de serviço');
    }
  };

  return (
    <AppContext.Provider value={{
      user, login, logout,
      parts, addPart, bulkAddParts, bulkUpdateQuantities, updatePart, refreshParts: fetchParts,
      bulkDeleteParts, bulkUpdateParts,
      brands, addBrand, refreshBrands: fetchBrands,
      clients, addClient, updateClient,
      orders, addOrder, updateOrder, deleteOrder,
      purchaseOrders, addPurchaseOrder, updatePurchaseOrder, deletePurchaseOrder,
      deletePart,
      settings, updateSettings
    }}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};