// every status an order can have, in the order it normally moves through them
export const ORDER_STATUSES = ['placed', 'preparing', 'served', 'paid', 'cancelled'];

// where each status may go next: no skipping stages, and paid/cancelled are final
export const NEXT_STATUSES = {
  placed: ['preparing', 'cancelled'],
  preparing: ['served', 'cancelled'],
  served: ['paid'],
  paid: [],
  cancelled: [],
};
