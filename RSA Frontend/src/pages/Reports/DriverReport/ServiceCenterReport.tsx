import { useEffect, useRef, useState } from 'react';
import { useUrlParam } from '../../../utils/urlSearch';
import { useNavigate, useParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import axios from 'axios';
import { DataTable } from 'mantine-datatable';
import Dropdown from '../../../components/Dropdown';
import { setPageTitle } from '../../../store/themeConfigSlice';
import IconShoppingBag from '../../../components/Icon/IconShoppingBag';
import IconTag from '../../../components/Icon/IconTag';
import IconCreditCard from '../../../components/Icon/IconCreditCard';
import IconPhone from '../../../components/Icon/IconPhone';
import { MONTHS, YEARS_FOR_FILTER } from '../constant'
import { CLOUD_IMAGE } from '../../../constants/status';
import defaultShowroomImage from '../../../assets/images/ChatGPT Image May 3, 2025, 04_44_15 PM.png'
import { LocateIcon } from 'lucide-react';
import { Booking } from '../../Bookings/Bookings';
import { BASE_URL } from '../../../config/axiosConfig';
import Swal from 'sweetalert2';
import { ROLES } from '../../../constants/roles';
import RSALogo from '../../../assets/images/RSALogo.png';
import { getImageUrl } from '../../../utils/imageUrl';


import { DebouncedSearch } from '../../../components/ui/ListControls';
const backendUrl = import.meta.env.VITE_BACKEND_URL;

type Showroom = {
  _id: string;
  name: string;
  image: string;
  location: string;
  phone: string;
  advance: number;
  cashInHand: number;
  showroomId: string;
};

interface FilterData {
  totalCollectedAmount: number,
  overallAmount: number,
  balanceAmountToCollect: number
}
const PAGE_SIZES = [10, 20, 30, 50, 100];

const ShowroomCashCollectionsReport = () => {
  const [showroom, setShowroom] = useState<Showroom | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [search, setSearch] = useState('');
  // opened from the header search: ?search=FILE-NUMBER
  useUrlParam('search', setSearch);
  const [totalBookings, setTotalBookings] = useState(0);
  const [inputValues, setInputValues] = useState<Record<string, string>>({});
  const [loadingStates, setLoadingStates] = useState<Record<string, boolean>>({});
  const [payableAmounts, setPayableAmounts] = useState<Record<string, number>>({})
  const [selectedBookings, setSelectedBookings] = useState<Set<string>>(new Set());
  const [inVoiceLoading, setInVoiceLoading] = useState<boolean>(false);

  const { id } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const isRtl = useSelector((state: any) => state.themeConfig.rtlClass) === 'rtl';
  const [selectedMonth, setSelectedMonth] = useState<string>(
    new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date())
  );
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear())
  const [filterData, setFilterData] = useState<FilterData>({
    totalCollectedAmount: 0,
    overallAmount: 0,
    balanceAmountToCollect: 0
  })
  const [startDate, setStartDate] = useState<string>('2025-03-01')
  const [endingDate, setEndingDate] = useState<string>('2025-03-31')

  const printRef = useRef<HTMLDivElement>(null);
  const role = localStorage.getItem('role') || '';
// Print functionality

const handlePrint = () => {
  const printContent = printRef.current;
  if (!printContent) return;

  const printWindow = window.open('', '_blank');
  if (!printWindow) return;

  // Filter bookings for the selected month and year
  const filteredBookings = bookings.filter(booking => {
    const bookingDate = new Date(booking.createdAt || '');
    const bookingMonth = bookingDate.toLocaleString('en-US', { month: 'long' });
    const bookingYear = bookingDate.getFullYear();
    return bookingMonth === selectedMonth && bookingYear === selectedYear;
  });

  const printHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Showroom Cash Collection Report - ${selectedMonth} ${selectedYear}</title>
      <style>
        body { 
          font-family: Arial, sans-serif; 
          margin: 20px;
          color: #000;
        }
        .header-container {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 30px;
          border-bottom: 2px solid #333;
          padding-bottom: 20px;
        }
        .logo-section {
          flex: 0 0 auto;
        }
        .logo {
          max-width: 150px;
          max-height: 80px;
          object-fit: contain;
        }
        .title-section {
          flex: 1;
          text-align: center;
        }
        .print-header h1 { 
          margin: 0; 
          color: #333;
          font-size: 24px;
        }
        .print-header h2 { 
          margin: 5px 0; 
          color: #666;
          font-size: 18px;
        }
        .showroom-info {
          margin-bottom: 20px;
          padding: 15px;
          background: #f9f9f9;
          border-radius: 5px;
          text-align: center;
        }
        .summary-cards {
          display: flex;
          justify-content: space-between;
          margin-bottom: 30px;
          gap: 15px;
        }
        .summary-card {
          flex: 1;
          padding: 15px;
          border: 1px solid #ddd;
          border-radius: 5px;
          text-align: center;
          background: #fff;
        }
        .summary-card h3 {
          margin: 0 0 10px 0;
          font-size: 14px;
          color: #666;
        }
        .summary-card .amount {
          font-size: 18px;
          font-weight: bold;
          color: #333;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 20px;
        }
        th, td {
          border: 1px solid #ddd;
          padding: 8px 12px;
          text-align: left;
          font-size: 12px;
        }
        th {
          background-color: #f5f5f5;
          font-weight: bold;
        }
        tr:nth-child(even) {
          background-color: #f9f9f9;
        }
        .no-data {
          text-align: center;
          padding: 20px;
          color: #666;
          font-style: italic;
        }
        @media print {
          body { margin: 0; }
          .summary-cards { break-inside: avoid; }
          table { break-inside: auto; }
          .logo { max-width: 120px; }
        }
        @page {
          margin: 0.5in;
        }
      </style>
    </head>
    <body>
      <div class="header-container">
        <div class="logo-section">
          <img src="${RSALogo}" alt="Company Logo" class="logo" />
        </div>
        <div class="title-section">
          <div class="print-header">
            <h1>Showroom Cash Collection Report</h1>
            <h2>${selectedMonth} ${selectedYear}</h2>
          </div>
        </div>
        <div class="logo-section" style="visibility: hidden;">
          <img src="${RSALogo}" alt="" class="logo" />
        </div>
      </div>

      ${showroom ? `
        <div class="showroom-info">
          <strong>Showroom:</strong> ${showroom.name} | 
          <strong>ID:</strong> ${showroom.showroomId} | 
          <strong>Phone:</strong> ${showroom.phone} | 
          <strong>Location:</strong> ${showroom.location}
        </div>
      ` : ''}

      <div class="summary-cards">
        <div class="summary-card">
          <h3>Total Collected Amount</h3>
          <div class="amount">₹${calculateFinacials()[0]}</div>
        </div>
        <div class="summary-card">
          <h3>Balance Amount To Collect</h3>
          <div class="amount">₹${calculateFinacials()[1]}</div>
        </div>
        <div class="summary-card">
          <h3>Overall Amount</h3>
          <div class="amount">₹${calculateFinacials()[2]}</div>
        </div>
      </div>

      ${filteredBookings.length > 0 ? `
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Date</th>
              <th>File Number</th>
              <th>Customer Vehicle Number</th>
            </tr>
          </thead>
          <tbody>
            ${filteredBookings.map((booking, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${new Date(booking.createdAt || '').toLocaleDateString('en-GB')}</td>
                <td>${booking.fileNumber || 'N/A'}</td>
                <td>${booking.customerVehicleNumber || 'N/A'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      ` : `
        <div class="no-data">
          No bookings found for ${selectedMonth} ${selectedYear}
        </div>
      `}

      <div style="margin-top: 30px; text-align: center; color: #666; font-size: 12px;">
        Generated on ${new Date().toLocaleDateString('en-GB')} at ${new Date().toLocaleTimeString()}
      </div>
    </body>
    </html>
  `;

  printWindow.document.write(printHtml);
  printWindow.document.close();
  
  // Wait for content to load before printing
  printWindow.onload = () => {
    printWindow.focus();
    printWindow.print();
    printWindow.onafterprint = () => printWindow.close();
  };
};
  // Set token for API requests
  const gettingToken = () => {
    const token = localStorage.getItem('token');
    if (token) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
    } else {
      navigate('/auth/boxed-signin');
    }
  };

  // Fetch showroom details
  const getShowroom = async () => {
    try {
      const response = await axios.get(`${backendUrl}/showroom/${id}`);
      setShowroom(response.data);
    } catch (error) {
      console.error("Error fetching showroom:", error);
    }
  };

const fetchBookings = async () => {
  if (!showroom?._id) {
    console.log("Showroom ID not available yet");
    return;
  }
  
  try {
    const response = await axios.get(`${backendUrl}/booking`, {
      params: {
        showroomId: showroom._id,
         forShowroomReport: true,
        search,
        page,
        limit: pageSize,
        
      }
    });
    
    // Map bookings to include totalAmountShowroom
       const updatedBookings = (Array.isArray(response.data?.bookings) ? response.data.bookings : []).map((booking: Booking) => ({
      ...booking,
      totalAmountShowroom: (booking?.insuranceAmount || 0) + (booking?.showroomAmount || 0),
      receivedAmountShowroom: booking?.receivedAmountShowroom || 0,
      showroomAmount: booking?.showroomAmount || 0,
      insuranceAmount: booking?.insuranceAmount || 0
    }));
    
    setBookings(updatedBookings);
    setTotalBookings(Number(response.data?.total) || updatedBookings.length);
    calculateFinacials(updatedBookings);
  } catch (error) {
    console.error("Error fetching bookings:", error);
  }
};
useEffect(() => {
  gettingToken();
  getShowroom();
}, [id]);

useEffect(() => {
  if (showroom?._id) {
    fetchBookings();
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [showroom, startDate, endingDate, search, page, pageSize]);

  useEffect(() => {
    dispatch(setPageTitle('Showroom Cash Collection Report'));
  }, [dispatch]);

  const handleInputChange = (bookingId: string, value: string) => {
    setInputValues((prev) => ({
      ...prev,
      [bookingId]: value,
    }));
  };

const handleApprove = async (bookingId: string, action: Boolean) => {
  const result = await Swal.fire({
    title: 'Are you sure?',
    text: "Do you want to approve this booking?",
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#3085d6',
    cancelButtonColor: '#d33',
    confirmButtonText: 'Yes, confirm it!'
  });
  
  if (result.isConfirmed) {
    try {
      setLoadingStates(prev => ({...prev, [bookingId]: true}));
      
      // Use backendUrl instead of BASE_URL
      await axios.put(`${backendUrl}/booking/${bookingId}`, {
        showroomApprove: action
      });
      
      // Refresh the bookings list
      await fetchBookings();
      
      Swal.fire('Confirmed!', 'The booking updated successfully.', 'success');
    } catch (error: any) {
      console.error("Error approving booking:", error);
      Swal.fire('Error!', error.response?.data?.message || 'Failed to update booking.', 'error');
    } finally {
      setLoadingStates(prev => ({...prev, [bookingId]: false}));
    }
  }
};

  const handleReceivedAmount = async (bookingId: string) => {
    const result = await Swal.fire({
      title: 'Are you sure?',
      text: "Do you want to udpate received amount?",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: 'Yes, confirm it!'
    });
    const amount = inputValues[bookingId]
    if (result.isConfirmed) {
      await axios.put(`${BASE_URL}/booking/${bookingId}`, {
        receivedAmountShowroom: amount
      });
      fetchBookings();
      Swal.fire('Confirmed!', 'The amount has been updated.', 'success');
    }
  };

  const handlePayablemount = async (bookingId: string) => {
    const result = await Swal.fire({
      title: 'Are you sure?',
      text: "Do you want to udpate showroom payable amount?",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: 'Yes, confirm it!'
    });
    const amount = payableAmounts[bookingId]
    if (result.isConfirmed) {
      await axios.put(`${BASE_URL}/booking/${bookingId}`, {
        showroomAmount: amount
      });
      fetchBookings();
      Swal.fire('Confirmed!', 'The amount has been updated.', 'success');
    }
  };

  // Function to calculate balance (adjust if your showroom logic is different)
const calculateBalance = (amount: string | number | undefined, receivedAmountShowroom: string | number | undefined) => {
  const parsedAmount = Number(amount) || 0;
  const parsedReceivedAmount = Number(receivedAmountShowroom) || 0;
  return (parsedAmount - parsedReceivedAmount).toFixed(2);
};

  const handleSelectAll = () => {
    if (selectedBookings.size === bookings.length) {
      // Deselect all
      setSelectedBookings(new Set());
    } else {
      // Select all
      const allIds = new Set(
        bookings
          .filter(booking => !booking.showroomApprove)
          .map((booking) => booking._id)
      );
      const idsArray = Array.from(allIds);

      setSelectedBookings(new Set(idsArray));
    }
  };

  const cols = [
    {
      accessor: '_id',
      title: '#',
      className: 'text-center',
      headerClassName: 'text-center',
      render: (_: Booking, index: number) => index + 1
    },
    {
      accessor: 'selectall',
      title: (
        <label className="flex items-center mt-2">
          <input
            type="checkbox"
            name="selectAll"
            className="mr-2"
            onChange={handleSelectAll}
          />
          <span>Select All</span>
        </label>
      ),
      render: (record: Booking) =>
        record._id !== 'total' ? <input
          type="checkbox"
          disabled={record.showroomApprove}
          checked={selectedBookings.has(record._id)}
          onChange={() => {
            if (record.showroomApprove) return; // Prevent state update if disabled
            setSelectedBookings((prevSelected) => {
              const updatedSelection = new Set(prevSelected);
              if (updatedSelection.has(record._id)) {
                updatedSelection.delete(record._id);
              } else {
                updatedSelection.add(record._id);
              }
              return updatedSelection;
            });
          }}
        /> : null
    },
    {
      accessor: 'createdAt',
      title: 'Date',
      cellsClassName: 'text-center',
      render: (record: Booking) =>
        `${new Date(record.createdAt || '').toLocaleDateString('en-GB')}, ${new Date(record.createdAt || '').toLocaleDateString('en-GB')}`
    },
    { accessor: 'fileNumber', title: 'File Number', cellsClassName: 'text-center', },
    {
      accessor: 'showroomAmount',
      cellsClassName: 'text-center',
      title: 'Payable Amount From Showroom',
      render: (record: Booking) => {
        return <div className='flex gap-2'>
          <input
            type="number"
            value={payableAmounts[record._id] || record?.showroomAmount || 0}
            className=' border py-2 px-2 border-gray-500 rounded-md h-9'
            onChange={(e) =>
              setPayableAmounts({
                ...payableAmounts,
                [record._id]: Number(e.target.value),
              })
            }
             disabled={ROLES.Manager === role}
          />
            <button
        className='bg-green-500 text-white p-2 rounded'
        onClick={() => {
          if (ROLES.Manager !== role) { // Only execute if not Manager
            handlePayablemount(record._id);
          }
        }}
        disabled={ROLES.Manager === role} // Disable for Manager
      >
            OK
          </button>
        </div>
      }
    },
    { accessor: 'insuranceAmount', cellsClassName: 'text-center', title: 'Payable Insurance From Showroom', render: (record: Booking) => <span className='text-center'>{record?.insuranceAmount || 0} </span> },
      {
    accessor: 'totalAmountShowroom',
    cellsClassName: 'text-center', 
    title: 'Total (Payable Amount + Payable Insurance)',
    render: (record: Booking) => (
      <span className='text-center'>
        {record?.totalAmountShowroom || 0}
      </span>
    )
  },
  {
  accessor: 'receivedAmountShowroom',
  cellsClassName: 'text-center',
  title: 'Received Amount(from showroom)',
  render: (booking: Booking) => (
    <div style={{ display: 'flex', alignItems: 'center' }} className='flex gap-2'>
      <input
        type="text"
        value={inputValues[booking._id] || booking.receivedAmountShowroom || ''}
        onChange={(e) => handleInputChange(booking._id, e.target.value)}
        className='border py-2 px-2 border-gray-500 rounded-md h-9'
        disabled={booking.showroomApprove || ROLES.Manager === role} // Disable for Manager
      />
      <button
        onClick={() => {
          if (ROLES.Manager !== role) { // Only execute if not Manager
            handleReceivedAmount(booking._id);
          }
        }}
        disabled={booking.showroomApprove || loadingStates[booking._id] || ROLES.Manager === role} // Disable for Manager
        style={{
          backgroundColor:
            Number(calculateBalance(booking.totalAmountShowroom || 0, inputValues[booking._id] || booking.receivedAmountShowroom || 0)) === 0
              ? '#28a745'
              : '#dc3545',
          color: 'white',
          border: 'none',
          borderRadius: '0.25rem',
          padding: '0.5rem',
          cursor: ROLES.Manager === role ? 'not-allowed' : 'pointer', // Change cursor for Manager
        }}
      >
        {loadingStates[booking._id] ? 'Loading...' : 'OK'}
      </button>
    </div>
  )
},
   {
    accessor: 'balance',
    title: 'Balance(from showroom)',
    cellsClassName: 'text-center',
    render: (booking: Booking) => {
      const effectiveReceivedAmount = inputValues[booking._id] || booking.receivedAmountShowroom || 0;
      return (
        <span
          style={{
            backgroundColor:
              Number(calculateBalance(booking.totalAmountShowroom || 0, effectiveReceivedAmount)) === 0
                ? '#e6ffe6'
                : '#ffe6e6',
            padding: '0.25rem 0.5rem',
            borderRadius: '0.25rem'
          }}
        >
          {calculateBalance(booking.totalAmountShowroom || 0, effectiveReceivedAmount)}
        </span>
      );
    }
      },

    {
      accessor: 'status',
      title: 'Status',
      cellsClassName: 'text-center',
      render: (record: Booking) =>
        <button className={`px-2 py-1 ${record.showroomApprove ? ' text-green-500' : 'text-red-500'} rounded`}>{record.showroomApprove ? 'Approved' : 'Not Approved	'}</button>
    },
   {
  accessor: 'showroomApprove',
  title: 'Approve',
  cellsClassName: 'text-center',
  render: (record: Booking) => (
    <button 
      className={`px-2 py-1 ${record.showroomApprove ? 'bg-gray-400' : 'bg-green-500'} text-white rounded`}
      onClick={() => !record.showroomApprove && handleApprove(record._id, true)}
      disabled={record.showroomApprove || loadingStates[record._id]}
    >
      {loadingStates[record._id] ? 'Processing...' : record.showroomApprove ? "Approved" : "Approve"}
    </button>
  )
}
  ];

  const handleMonth = (month: string) => {
    setSelectedMonth(month);
    updateDateRange(month, selectedYear);
  };

  const handleYear = (year: number) => {
    setSelectedYear(year);
    updateDateRange(selectedMonth, year);
  };

  const updateDateRange = (month = "January", year: number) => {
    const monthIndex = new Date(`${month} 1, ${year}`).getMonth(); // Convert month name to index

    // Start date: First day of the selected month
    const firstDay = new Date(year, monthIndex, 1);

    // End date: Last day of the selected month
    const lastDay = new Date(year, monthIndex + 1, 0);

    // Ensure proper formatting to "YYYY-MM-DD"
    setStartDate(`${year}-${String(monthIndex + 1).padStart(2, '0')}-01`);
    setEndingDate(lastDay.toISOString().slice(0, 10));
  };

  const calculateFinacials = (newBookings: Booking[] = bookings) => {
  let totalCollectedAmount = 0;
  let balanceAmount = 0;
  let overallAmount = 0;

  newBookings?.forEach((booking) => {
    const showroomAmount = booking.showroomAmount || 0;
    const insuranceAmount = booking.insuranceAmount || 0;
    const receivedAmount = booking.receivedAmountShowroom || 0;
    const partialAmount = booking.partialAmount || 0;

    totalCollectedAmount += booking.partialPayment ? partialAmount : receivedAmount;

    balanceAmount += booking.partialPayment
      ? (showroomAmount + insuranceAmount) - partialAmount
      : (showroomAmount + insuranceAmount) - receivedAmount;

    overallAmount += showroomAmount + insuranceAmount;
  });

  return [totalCollectedAmount, balanceAmount, overallAmount];
};

  const handleNavigateInvoicePage = () => {
    setInVoiceLoading(true)
    const invoiceBookings = bookings.filter((booking) => selectedBookings.has(booking._id))
    navigate('/servicecenterreport/selectiveInvoice', { state: { bookings: invoiceBookings, role: 'Showroom' } });
  };

  return (
    <div>
      <div className="pt-5">
        {/* Showroom Details Section */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-5">
          <div className="panel w-full">
            <div className="flex items-center justify-between mb-5">
              <h5 className="font-semibold text-lg dark:text-white-light">
                Showroom Cash Collection Report
              </h5>
            </div>
            <div className="mb-5 flex flex-col justify-center items-center">
              <img
                src={showroom?.image ? getImageUrl(showroom.image) : defaultShowroomImage}
                alt="Showroom"
                className="w-24 h-24 rounded-full object-cover mb-5 border-2"
              />
              <p className="font-semibold text-primary text-xl">{showroom?.name}</p>
              <span>{showroom?.showroomId}</span>
              <ul className="mt-5 gap-5 font-semibold text-white-dark flex items-center justify-center">
                <li className="flex items-center gap-2">
                  <IconPhone className="text-black" />
                  <span>{showroom?.phone}</span>
                </li>
                <li className="flex items-center justify-center">
                  <span><LocateIcon size={18} /></span>
                  <span>{showroom?.location || "N/A"}</span>
                </li>
              </ul>
            </div>
          </div>

          {/* Cash in Hand Section */}
          <div className="panel w-full flex flex-col items-center justify-center">
            <h5 className="font-semibold text-lg dark:text-white-light mb-3">
              Net Total Amount in Hand
            </h5>
            <p className="text-2xl font-bold text-primary">₹{showroom?.cashInHand || 0}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-1 gap-5 my-2 ">
          <div className="panel">
            <div className="mb-5 flex justify-between">
              <h5 className="font-semibold text-lg dark:text-white-light">Filter Monthly Report</h5>
              <div className='flex justify-end'>
                <div className="inline-flex mb-5 mr-2">
                  <button className="btn btn-outline-primary ltr:rounded-r-none rtl:rounded-l-none">{selectedMonth}</button>
                  <div className="dropdown">
                    <Dropdown
                      placement={`${isRtl ? 'bottom-start' : 'bottom-end'}`}
                      btnClassName="btn btn-outline-primary ltr:rounded-l-none rtl:rounded-r-none dropdown-toggle before:border-[5px] before:border-l-transparent before:border-r-transparent before:border-t-inherit before:border-b-0 before:inline-block hover:before:border-t-white-light h-full"
                      button={<span className="sr-only">Filter by Month:</span>}
                    >
                      <ul className="!min-w-[170px]">
                        {
                          MONTHS.map((month: string, index: number) => (
                            <li
                              key={index}
                            >
                              <button
                                onClick={() => handleMonth(month)}
                                type="button"
                              >
                                {month}
                              </button>
                            </li>
                          ))
                        }
                      </ul>
                    </Dropdown>
                  </div>
                </div>
                <div className="inline-flex mb-5 dropdown">
                  <button className="btn btn-outline-primary ltr:rounded-r-none rtl:rounded-l-none">{selectedYear}</button>
                  <Dropdown
                    placement={`${isRtl ? 'bottom-start' : 'bottom-end'}`}
                    btnClassName="btn btn-outline-primary ltr:rounded-l-none rtl:rounded-r-none dropdown-toggle before:border-[5px] before:border-l-transparent before:border-r-transparent before:border-t-inherit before:border-b-0 before:inline-block hover:before:border-t-white-light h-full"
                    button={<span className="sr-only">All Years</span>}
                  >
                    <ul className="!min-w-[170px]">
                      <li><button type="button">All Years</button></li>
                      {
                        YEARS_FOR_FILTER.map((year: number, index: number) => (
                          <li key={index}>
                            <button
                              type="button"
                              onClick={() => handleYear(year)}
                            >
                              {year}
                            </button>
                          </li>
                        ))
                      }
                    </ul>
                  </Dropdown>
                </div>
              </div>
            </div>
             {/* Print Button */}
                <button 
                  className="btn btn-primary ml-2"
                  onClick={handlePrint}
                >
                  Print Report
                </button>
            <div className="space-y-4" ref={printRef}>
              <div className="border border-[#ebedf2] rounded dark:bg-[#1b2e4b] dark:border-0">
                <div className="flex items-center justify-between p-4 py-4">
                  <div className="grid place-content-center w-9 h-9 rounded-md bg-secondary-light dark:bg-secondary text-secondary dark:text-secondary-light">
                    <IconShoppingBag />
                  </div>
                  <div className="ltr:ml-4 rtl:mr-4 flex items-start justify-between flex-auto font-semibold">
                    <h6 className="text-white-dark text-base  dark:text-white-dark">
                      Total Collected Amount in {selectedMonth}
                      <span className="block text-base text-[#515365] dark:text-white-light">₹{calculateFinacials()[0]}</span>
                    </h6>
                  </div>
                </div>
              </div>
              <div className="border border-[#ebedf2] rounded dark:bg-[#1b2e4b] dark:border-0">
                <div className="flex items-center justify-between p-4 py-4">
                  <div className="grid place-content-center w-9 h-9 rounded-md bg-info-light dark:bg-info text-info dark:text-info-light">
                    <IconTag />
                  </div>
                  <div className="ltr:ml-4 rtl:mr-4 flex items-start justify-between flex-auto font-semibold">
                    <h6 className="text-white-dark text-base dark:text-white-dark">
                      Balance Amount To Collect in {selectedMonth}
                      <span className="block text-base text-[#515365] dark:text-white-light">₹{calculateFinacials()[1]}</span>
                    </h6>
                  </div>
                </div>
              </div>
              {
                (selectedMonth && selectedMonth !== 'All Months') && <div className="border border-[#ebedf2] rounded dark:bg-[#1b2e4b] dark:border-0">
                  <div className="flex items-center justify-between p-4 py-4">
                    <div className="grid place-content-center w-9 h-9 rounded-md bg-info-light dark:bg-info text-info dark:text-info-light">
                      <IconCreditCard />
                    </div>
                    <div className="ltr:ml-4 rtl:mr-4 flex items-start justify-between flex-auto font-semibold">
                      <h6 className="text-white-dark text-base dark:text-white-dark">
                        Overall Amount in {selectedMonth}
                        <span className="block text-base text-[#515365] dark:text-white-light">₹{calculateFinacials()[2]}</span>
                      </h6>
                    </div>
                  </div>
                </div>
              }
            </div>
          </div>
        </div>

        {/* Report Table */}
        <div className="panel mt-6">
          <div className="flex flex-col md:flex-row items-center justify-between mb-5">
            <button className="btn btn-primary" onClick={handleNavigateInvoicePage}>Generate Invoice</button>
            <div className="mt-3 md:mt-0">
              <DebouncedSearch
                value={search}
                placeholder="Search file no., vehicle, customer…"
                onSearch={(v) => {
                  setPage(1);
                  setSearch(v);
                }}
              />
            </div>
          </div>
          <div className="datatables">
            <DataTable
              className="whitespace-nowrap table-hover"
              records={bookings.map((item) => ({ ...item, id: item._id }))}
              columns={cols}
              highlightOnHover
              totalRecords={totalBookings}
              recordsPerPage={pageSize}
              page={page}
              onPageChange={setPage}
              recordsPerPageOptions={[10, 20, 50,100,200,500]}
              onRecordsPerPageChange={(n) => {
                setPageSize(n);
                setPage(1);
              }}
              minHeight={400}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default ShowroomCashCollectionsReport;
