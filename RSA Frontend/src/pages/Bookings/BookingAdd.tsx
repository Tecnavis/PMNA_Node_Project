// @ts-nocheck
import React, { useState, useEffect, ChangeEvent, Fragment, useRef, useCallback } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import Swal from 'sweetalert2';
import { FaEye, FaEyeSlash } from 'react-icons/fa';
import { Dialog, DialogPanel, Transition, TransitionChild } from '@headlessui/react';
import axios, { AxiosError } from 'axios';
import styles from './bookingAdd.module.css';
import { IoIosCloseCircleOutline } from 'react-icons/io';
import Select from 'react-select';
import ShowroomCreate from './ShowroomCreateModal';
import { GiPathDistance } from 'react-icons/gi';
import ConfirmationModal from '../ConfirmationModal/ConfirmationModal';
import IconPlus from '../../components/Icon/IconPlus';
import { Booking } from './Bookings';
import { getDistance } from '../../services/olaMapApi';
import { DUMMY_SHOWROOM } from './constant';
import Flatpickr from 'react-flatpickr';
import 'flatpickr/dist/themes/material_blue.css';
import toast from 'react-hot-toast';
import { redeemShowroomReward } from '../../services/rewardService';
import ReddemModal from './ReddemModal';
import RouteBookingMap from '../../components/RouteBookingMap';

export interface Company {
    _id: string;
    name: string;
    idNumber: string;
    creditLimitAmount: number;
    cashInHand: number;
    phone: string;
    personalPhoneNumber: string;
    password: string;
    vehicle: [
        {
            serviceType: {
                _id: string;
                serviceName: string;
                firstKilometer: number;
                additionalAmount: number;
                firstKilometerAmount: number;
                expensePerKm: number;
            };
            basicAmount: number;
            kmForBasicAmount: number;
            overRideCharge: number;
            vehicleNumber: string;
        }
    ];
    image: string;
}

export interface Baselocation {
    _id: string;
    baseLocation: string;
    latitudeAndLongitude: string;
}

export interface ExtendedBaselocation extends Baselocation {
    distance: number;
}

export interface Showroom {
    _id: string;
    name: string;
    latitudeAndLongitude: string;
    services: {
        bodyShop: {
            amount: number;
            selected: boolean;
        };
    };
    rewardPoints: number
}

export interface Driver {
    _id: string;
    name: string;
    idNumber: string;
    phone: string;
    personalPhoneNumber: string;
    isLeave?: boolean;
    status?: string;
    password: string;
    vehicle: [
        {
            serviceType: {
                _id: string;
                serviceName: string;
                firstKilometer: number;
                additionalAmount: number;
                firstKilometerAmount: number;
                expensePerKm: number;
            };
            basicAmount: number;
            kmForBasicAmount: number;
            overRideCharge: number;
            vehicleNumber: string;
        }
    ];
    image: string;
    distance?: string;
}

export interface Provider {
    _id: string;
    name: string;
    companyName: string;
    baseLocation: {
        _id: string;
        baseLocation: string;
        latitudeAndLongitude: string;
    };
    idNumber: string;
    creditAmountLimit: number;
    phone: string;
    personalPhoneNumber: string;
    password: string;
    serviceDetails: [
        {
            serviceType: {
                _id: string;
                serviceName: string;
                firstKilometer: number;
                additionalAmount: number;
                firstKilometerAmount: number;
                expensePerKm: number;
            };
            basicAmount: number;
            kmForBasicAmount: number;
            overRideCharge: number;
            vehicleNumber: string;
        }
    ];
    image: string;
}

export interface ServiceType {
    _id: string;
    serviceName: string;
    expensePerKm: number;
    firstKilometerAmount: number;
    additionalAmount: number;
    firstKilometer: number;
}

export interface SelectedEntity {
    name?: string;
    id: string;
    payableAmount?: number;
    afterExpence?: number;
    details?: any;
}

type ShowroomOptions = {
    value: string,
    label: string,
    points: number,
    latitudeAndLongitude: string,
    insurenceAmount: number,
    name: string
}
const useDebounce = <T,>(value: T, delay: number): T => {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);

    return () => {
      clearTimeout(handler);
    };
  }, [value, delay]);

  return debouncedValue;
};

const BookingAdd: React.FC = () => {

    const locationFromOpen = useLocation();
    const params = new URLSearchParams(locationFromOpen.search);
    const message = params.get('message');
    const isMessageTrue = message === 'true';
    if (isMessageTrue) {
        console.log('this is true')
    } else {
        console.log('this is false')
    }

    const backendUrl = import.meta.env.VITE_BACKEND_URL;
    const navigate = useNavigate();
    const id = useParams();
    const [workType, setWorkType] = useState<string>('');
    const [role, setRole] = useState<string>('');
    const [cashInHand, setCashInHand] = useState<number>(0);
    const [driverLoader, setDriverLoader] = useState<boolean>(false);

    const [trappedLocation, setTrappedLocation] = useState<string>('');
    const [PayableAmount, setPayableAmount] = useState<number>(0);
    const [totalDriverDistence, setTotalDriverDistence] = useState<number | null>(null);
    const [afterExpence, setAfterExpence] = useState<number>(0);
    const [updatedAmount, setUpdatedAmout] = useState<number | null>(null);
    const [driverSalary, setDriverSalary] = useState<number | null>(null);
    const [selectedVehicleType, setSelectedVehicleType] = useState<string>('');
    const [serviceTypes, setServiceTypes] = useState<ServiceType[]>([]);
    const [selectedServiceType, setSelectedServiceType] = useState<ServiceType | null>(null);
    const [adjustmentValue, setAdjustmentValue] = useState<number | null>(null);
    const [totalAmount, setTotalAmount] = useState<number | null>(null);
    const [confirmationVisible, setConfirmationVisible] = useState(false);
    const [drivers, setDrivers] = useState<Driver[]>([]);
    const [providers, setProviders] = useState<Provider[]>([]);
    const [pickupDate, setPickupDate] = useState<string>('');
    const [customerName, setCustomerName] = useState<string>('');
    const [mob1, setMob1] = useState<string>('');
    const [mob2, setMob2] = useState<string>('');
    const [customerVehicleNumber, setCustomerVehicleNumber] = useState<string>('');
    const [brandName, setBrandName] = useState<string>('');
    const [comments, setComments] = useState<string>('');
    const [companies, setCompanies] = useState<Company[]>([]);
    const [showrooms, setShowrooms] = useState<Showroom[]>([]);
    const [showroom, setShowroom] = useState<string>();
    const [baseLocations, setBaseLocations] = useState<Baselocation[]>([]);
    const [sortedBaseLocations, setSortedBaseLocations] = useState<ExtendedBaselocation[]>([]);
    const [fileNumber, setFileNumber] = useState<string>('');
    const [location, setLocation] = useState<string>('');
    const [latitudeAndLongitude, setLatitudeAndLongitude] = useState<string>('');
    const [selectedCompany, setSelectedCompany] = useState<Company | null>(null);
    const [modal6, setModal6] = useState(false);
    const [isLifting, setIsLifting] = useState(false);
    const [rewardAmount, setRewardAmount] = useState<number>(0);
    const [bookingRewardAmount, setBookingRewardAmount] = useState<number | null>(null);
    const [openRedeemModal, setOpenRedeemModal] = useState<boolean>(false);
    const [selectedEntity, setSelectedEntity] = useState<SelectedEntity | null>();
    const [selectedBaseLocation, setSelectedBaseLocation] = useState<{ id: string; latitudeAndLongitude: string } | null>(null);
    const [selectedShowroom, setSelectedShowroom] = useState<{ id: string; latitudeAndLongitude: string; name: string; insurenceAmount: number | null } | null>(null);
    const [totalDistance, setTotalDistance] = useState<string>('');
    const [name, setName] = useState<string>('');
    const [idNumber, setIdNumber] = useState<string>('');
    const [phone, setPhone] = useState<string>('');
    const [personalPhoneNumber, setPersonalPhoneNumber] = useState<string>('');
    const [loading, setLoading] = useState<boolean>(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [modal2, setModal2] = useState(false);
    const [showBtn, setShowBtn] = useState(false);
    const [serviceCategory, setServiceCategory] = useState<string>('');
    const [accidentOption, setAccidentOption] = useState<string>('');
    const [insuranceAmount, setInsuranceAmount] = useState<string>('');
    const [pickupDistence, setPickupDistence] = useState<string>('Distance not available');
    const [pickupLat, pickupLng] = latitudeAndLongitude.split(',');
    const [baseLat, baseLng] = selectedBaseLocation?.latitudeAndLongitude ? selectedBaseLocation?.latitudeAndLongitude.split(',') : [null, null];
    const [showroomLat, showroomLng] = selectedShowroom?.latitudeAndLongitude ? selectedShowroom?.latitudeAndLongitude.split(',') : [null, null];
      const debouncedServiceType = useDebounce(selectedServiceType, 300);

    const uid = id.id;
    const [showMap, setShowMap] = useState<boolean>(false);
    const workTypeRef = useRef<HTMLInputElement>(null);
    const totalDistanceRef = useRef<HTMLInputElement>(null);
 const adjustmentValueRef = useRef<HTMLInputElement>(null);

    const trapedLocationRef = useRef<HTMLInputElement>(null);
    const totalDriverDistenceRef = useRef<HTMLInputElement>(null);
    const mob1Ref = useRef<HTMLInputElement>(null);
    const customerNameRef = useRef<HTMLInputElement>(null);
    const accidentOptionRef = useRef<HTMLInputElement>(null);
    const totalAmountRef = useRef<HTMLInputElement>(null);
    const updatedAmountRef = useRef<HTMLInputElement>(null);
    const serviceCategoryRef = useRef<HTMLInputElement>(null);
    const selectedServiceTypeRef = useRef<HTMLSelectElement>(null);
    const selectedEndityRef = useRef<HTMLInputElement>(null);
    const companyRef = useRef<HTMLSelectElement>(null);
    const fileNumberRef = useRef<HTMLInputElement>(null);
    const locationRef = useRef<HTMLInputElement>(null);
    const latitudeAndLongitudeRef = useRef<HTMLInputElement>(null);
    const baselocationRef = useRef<any>(null);
    const selectedShowroomRef = useRef<any>(null);
//    ------------------------------------------------------------- // 
// Add provider optimization states
const [allProviders, setAllProviders] = useState<Provider[]>([]);
const [providerCache, setProviderCache] = useState<Record<string, Provider[]>>({});

  // Add this at the top of your component
const [allDrivers, setAllDrivers] = useState<Driver[]>([]);
const [driverCache, setDriverCache] = useState<Record<string, Driver[]>>({});

// Your existing parseLatLng function
const parseLatLng = (latLngString: string): { lat: number; lng: number } | null => {
  if (!latLngString) return null;
  const coords = latLngString.split(',').map(coord => parseFloat(coord.trim()));
  if (coords.length >= 2 && !isNaN(coords[0]) && !isNaN(coords[1])) {
    return { lat: coords[0], lng: coords[1] };
  }
  return null;
};
    // check the page for token and redirect
    useEffect(() => {
        const token = localStorage.getItem('token');
        const role = localStorage.getItem('role');
        if (role === 'admin') {
            setRole(role);
        } else if (role !== 'admin') {
            const name = localStorage.getItem('name');
            if (name) {
                setRole(`${role}-${name}`);
            } else {
                console.error('No user found');
            }
        }
        if (token) {
            axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
            console.error('Token  found in localStorage');
        } else {
            navigate('/auth/boxed-signin');
            console.error('Token not found in localStorage');
        }
    }, []);
 // Fetch all drivers once
    useEffect(() => {
        const fetchAllDrivers = async () => {
            try {
                const response = await axios.get(`${backendUrl}/driver/driverBooking`);
                setAllDrivers(response.data);
            } catch (error) {
                console.error('Error fetching drivers:', error);
            }
        };
        fetchAllDrivers();
    }, []);

     // Trigger driver fetching on debounced service type
   // Add abort controller for distance calculations
useEffect(() => {
  const abortController = new AbortController();
  
  if (debouncedServiceType?._id && totalDistance && pickupLat && pickupLng) {
    fetchDriversByServiceType(debouncedServiceType._id);
  }
  
  return () => abortController.abort();
}, [debouncedServiceType, totalDistance, pickupLat, pickupLng]);

  // Fetch all providers once on component mount
useEffect(() => {
  const fetchAllProviders = async () => {
    try {
      const response = await axios.get(`${backendUrl}/provider/providerBooking`);
      setAllProviders(response.data);
    } catch (error) {
      console.error('Error fetching providers:', error);
    }
  };
  fetchAllProviders();
}, []);

// Optimized fetch with server-side filtering
const fetchProvidersByServiceType = useCallback(async (serviceTypeId: string) => {
  if (!serviceTypeId) return;

  // Check cache first
  if (providerCache[serviceTypeId]) {
    setProviders(providerCache[serviceTypeId]);
    return;
  }

  try {
    // Use server-side filtering
    const response = await axios.get(`${backendUrl}/provider/providerBooking`, {
      params: { serviceTypeId }
    });
    
    // Cache the result
    setProviderCache(prev => ({ ...prev, [serviceTypeId]: response.data }));
    setProviders(response.data);
  } catch (error) {
    console.error('Error fetching providers by service type:', error);
    // Fallback to client-side filtering
    fallbackFilterProviders(serviceTypeId);
  }
}, [providerCache]);

// Fallback client-side filtering
const fallbackFilterProviders = useCallback((serviceTypeId: string) => {
  if (!allProviders.length) return;

  const filteredProviders = allProviders.filter((provider: any) => 
    provider.serviceDetails.some((center: any) => center.serviceType?._id === serviceTypeId)
  );
  
  setProviders(filteredProviders);
}, [allProviders]);
    // Fetching companies
    const fetchCompanies = async () => {
        try {
            const response = await axios.get(`${backendUrl}/company`);
            setCompanies(response.data);
        } catch (error) {
            console.error('Error fetching company:', error);
        }
    };

    // handling company
    const handleCompanyChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const selectedId = e.target.value;
        const company = companies.find((comp) => comp?._id === selectedId) || null;
        const companyName = companies.find((comp) => comp?.name === selectedId) || null;

        setSelectedCompany(company);

    };

    // fetching baselocations
    const fetchBaselocation = async () => {
        try {
            const response = await axios.get(`${backendUrl}/baselocation`);
            setBaseLocations(response.data.data);
        } catch (error) {
            console.error('Error fetching baselocation:', error);
        }
    };

    // Function to generate a unique ID for Payment Work
    const generateFileNumber = () => {
        const uniqueId = `${Date.now()}`;
        return `PMNA-${uniqueId}`;
    };

    // checking work type for condition
    const handleWorkTypeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const selectedWorkType = e.target.value;
        setSelectedCompany(null);
        setWorkType(selectedWorkType);
        setSelectedEntity(null);

        // Generate file number only for Payment Work
        if (selectedWorkType === 'PaymentWork') {
            setFileNumber(generateFileNumber());
        } else {
            setFileNumber('');
        }
    };

    // calculating the latitude and longitude for the baselocation
    useEffect(() => {
        if (latitudeAndLongitude && baseLocations.length > 0) {
            calculateDistances();
        }
    }, [latitudeAndLongitude, baseLocations]);

    // checking the pickup location and baselocation distance
    const getDistanceAndDuration = async (origin: any, destination: any, id: any) => {
        try {
           const response = await axios.post(`${backendUrl}/olamaps-proxy`, null, {
  params: {
    origin: `${origin.lat},${origin.lng}`,
    destination: `${destination.lat},${destination.lng}`,
    api_key: import.meta.env.VITE_REACT_APP_API_KEY,
  },
  timeout: 30000,
});

            // Extract distance from the correct path
            const distance = response.data.routes[0]?.legs[0]?.distance;

            return { id, distance: distance / 1000 }; // Convert to km if needed
        } catch (error) {
            console.error('Error fetching distance:', error);
            return { id, distance: null };
        }
    };

    const calculateDistances = async () => {
        const originCoords = latitudeAndLongitude?.split(',').map(Number);
        if (isNaN(originCoords[0]) || isNaN(originCoords[1])) {
  console.error('Invalid origin coordinates');
  return;
}
        const origin = { lat: originCoords[0], lng: originCoords[1] };

        const distancePromises = baseLocations.map(async (location) => {
            const destinationCoords = location?.latitudeAndLongitude?.split(',').map(Number);
            const destination = { lat: destinationCoords[0], lng: destinationCoords[1] };
            return await getDistanceAndDuration(origin, destination, location?._id);
        });

        const distances = await Promise.all(distancePromises);

        const sortedLocations = baseLocations
            .map((location) => {
                const matchedDistance = distances.find((d) => d.id === location?._id);
                return {
                    ...location,
                    distance: matchedDistance?.distance ?? Number.MAX_SAFE_INTEGER, // Fallback for missing distance
                };
            })
            .sort((a, b) => a.distance - b.distance);

        setSortedBaseLocations(sortedLocations);
    };

    // fetching all showrooms
    const fetchShowroom = async () => {
        try {
            const response = await axios.get(`${backendUrl}/showroom`);
            const list = Array.isArray(response.data) ? response.data : [];
            list.push(DUMMY_SHOWROOM);
            setShowrooms(list);
        } catch (error) {
            console.error('Error fetching showrooms:', error);
        }
    };

    //handle open modal for creating showroom
    const handleOpenModal = async (e: React.MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        setModal2(true);
    };

    //handle close modal for creating showroom
    const handleCloseModal = async () => {
        setModal2(false);
        fetchShowroom();
    };

    // handling the input for the change dropoff location
    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const updatedName = e.target.value;

        setSelectedShowroom((prev) => (prev ? { ...prev, name: updatedName } : { id: '', latitudeAndLongitude: '', name: updatedName, insurenceAmount: null }));
    };

    // handling the input for the change dropoff latitude and longitude
    const handleLatitudeAndLongitudeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const updatedValue = e.target.value;

        setSelectedShowroom((prev) => (prev ? { ...prev, latitudeAndLongitude: updatedValue } : { id: '', latitudeAndLongitude: updatedValue, name: '', insurenceAmount: null }));
    };

    //   handling the traped location
    const handleTrappedLocationChange = (e: any) => {
        setSelectedServiceType(null);
        setSelectedEntity(null);
        setAdjustmentValue(null);
        setInsuranceAmount('');
        setUpdatedAmout(null);
        setTrappedLocation(e.target.value);
    };

    // getting service types
    const fetchServiceTypes = async () => {
        if (!totalDistance) {
            return
        }
        try {
            const response = await axios.get(`${backendUrl}/serviceType`);
            setServiceTypes(response.data);
        } catch (error) {
            console.error('Error fetching service types:', error);
        }
    };

    // Handle service type change
    const handleServiceTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const serviceTypeId = e.target.value;
        const selectedService = serviceTypes.find((item) => item?._id === serviceTypeId);

        setSelectedEntity(null);
        if (selectedService) {
            setSelectedServiceType(selectedService);
            // fetchAndFilterDrivers(serviceTypeId);
    fetchProvidersByServiceType(serviceTypeId);
        }
    };

    useEffect(() => {
        fetchServiceTypes();
    }, [totalDistance]);

    // Optimized fetch with server-side filtering
    const fetchDriversByServiceType = useCallback(async (serviceTypeId: string) => {
        if (!totalDistance || !serviceTypeId || !pickupLat || !pickupLng) {
            return;
        }

        // Check cache first
        if (driverCache[serviceTypeId]) {
            setDrivers(driverCache[serviceTypeId]);
            return;
        }

        setDriverLoader(true);
        try {
            // IMPORTANT: You need to update your backend endpoint to accept serviceTypeId parameter
            const response = await axios.get(`${backendUrl}/driver/driverBooking`, {
                params: { serviceTypeId }
            });
            
            // Only calculate distances for returned drivers
            const driversWithDistance = await Promise.all(
                response.data.map(async (driver: any) => {
                    if (driver?.currentLocation) {
                        try {
                            const latLng = driver.currentLocation.split(",");
                            const distance = await getDistance(latLng[0], latLng[1], { lat: pickupLat, lng: pickupLng });
                            return { ...driver, distance };
                        } catch (error) {
                            console.error('Error calculating distance:', error);
                            return { ...driver, distance: "Distance not available" };
                        }
                    }
                    return { ...driver, distance: "Distance not available" };
                })
            );

            const sortedDrivers = driversWithDistance.sort((a: any, b: any) => {
                const distanceA = parseFloat(a.distance);
                const distanceB = parseFloat(b.distance);
                if (isNaN(distanceA)) return 1;
                if (isNaN(distanceB)) return -1;
                return distanceA - distanceB;
            });

            // Cache the result
            setDriverCache(prev => ({ ...prev, [serviceTypeId]: sortedDrivers }));
            setDrivers(sortedDrivers);
        } catch (error) {
            console.error('Error fetching drivers by service type:', error);
            // Fallback to client-side filtering if server-side fails
            fallbackFilterDrivers(serviceTypeId);
        } finally {
            setDriverLoader(false);
        }
    }, [totalDistance, pickupLat, pickupLng, driverCache]);

    // Fallback function if server-side filtering fails
    const fallbackFilterDrivers = useCallback(async (serviceTypeId: string) => {
        if (!allDrivers.length || !pickupLat || !pickupLng) return;

        const filteredDrivers = allDrivers.filter((driver: any) => 
            driver.vehicle.some((vehicle: any) => vehicle.serviceType?._id === serviceTypeId)
        );

        const driversWithDistance = await Promise.all(
            filteredDrivers.map(async (driver: any) => {
                if (driver?.currentLocation) {
                    try {
                        const latLng = driver.currentLocation.split(",");
                        const distance = await getDistance(latLng[0], latLng[1], { lat: pickupLat, lng: pickupLng });
                        return { ...driver, distance };
                    } catch (error) {
                        return { ...driver, distance: "Distance not available" };
                    }
                }
                return { ...driver, distance: "Distance not available" };
            })
        );

        const sortedDrivers = driversWithDistance.sort((a: any, b: any) => {
            const distanceA = parseFloat(a.distance);
            const distanceB = parseFloat(b.distance);
            if (isNaN(distanceA)) return 1;
            if (isNaN(distanceB)) return -1;
            return distanceA - distanceB;
        });

        setDrivers(sortedDrivers);
    }, [allDrivers, pickupLat, pickupLng]);
    // Fetch providers and apply filter
    const fetchAndFilterProviders = async (serviceTypeId: string) => {
        try {
            const response = await axios.get(`${backendUrl}/provider/providerBooking`);
            const allProviders = response.data;
            const filteredProviders = allProviders.filter((provider: any) => 
                provider.serviceDetails.some((center: any) => center.serviceType?._id === serviceTypeId)
            );
            setProviders(filteredProviders);
        } catch (error) {
            console.error('Error fetching providers:', error);
        }
    };

    // opening modal for selecting driver and provider
    const openDriverModal = async () => {
        setModal6(true);
         // Fetch providers if service type is selected and not already cached
    if (selectedServiceType?._id && !providerCache[selectedServiceType._id]) {
        try {
            await fetchProvidersByServiceType(selectedServiceType._id);
        } catch (error) {
            console.error('Error fetching providers for modal:', error);
        }
    }
        // calulating the payable and expence amount (payment work)
        if (!selectedCompany) {

            const baseKm = selectedServiceType?.firstKilometer || 0;
            const distance = parseFloat(totalDistance);
            const kilometerLessed = distance > baseKm ? distance - baseKm : baseKm;
            if (distance > baseKm) {

                const lessedAmt = kilometerLessed * (selectedServiceType?.additionalAmount || 0);
                const PayableAmount = lessedAmt + (selectedServiceType?.firstKilometerAmount || 0);
                const totalExpence = parseFloat(totalDistance) * (selectedServiceType?.expensePerKm || 0);
                const afterExpence = PayableAmount - totalExpence;

                setPayableAmount(PayableAmount);
                setAfterExpence(afterExpence);

            } else {
                setPayableAmount(selectedServiceType?.firstKilometerAmount || 0);
                setAfterExpence(selectedServiceType?.expensePerKm || 0);
            }
        } else {
            let getServiceType = selectedCompany.vehicle.find((vehicle) => vehicle.serviceType && vehicle.serviceType._id === selectedServiceType?._id);

            if (!getServiceType) {
                // @ts-ignore
                getServiceType = selectedCompany.vehicle.find((vehicle) => vehicle.serviceType && vehicle.serviceType === selectedServiceType?._id);
            }

            const baseKm = getServiceType?.kmForBasicAmount || 0;
            const distance = parseFloat(totalDistance);

            const kilometerLessed = distance > baseKm ? distance - baseKm : baseKm;
            if (distance > baseKm) {
                const lessedAmt = kilometerLessed * (getServiceType?.overRideCharge || 0);
                const PayableAmount = lessedAmt + (getServiceType?.basicAmount || 0);
                const totalExpence = parseFloat(totalDistance) * (selectedServiceType?.expensePerKm || 0);
                const afterExpence = PayableAmount - totalExpence;
                setPayableAmount(PayableAmount);
                setAfterExpence(afterExpence);
            } else {

                setPayableAmount(getServiceType?.basicAmount || 0);
                setAfterExpence(selectedServiceType?.expensePerKm || 0);
            }

        }
    };

    // closing modal for selecting driver and provider
    const closeDriverModal = async () => {
        setModal6(false);
    };

    const handleSelect = (entity: any) => {
        if (entity.vehicle) {
            // Entity is a driver
            setSelectedEntity({
                name: entity.name,
                id: entity?._id, // Only storing the ID part
                payableAmount: PayableAmount,
                afterExpence: afterExpence,
                details: entity.vehicle, // Setting vehicle details
            });
        } else if (entity.serviceDetails) {
            // Entity is a provider
            setSelectedEntity({
                name: entity.name,
                id: entity?._id, // Only storing the ID part
                payableAmount: PayableAmount,
                afterExpence: afterExpence,
                details: entity.serviceDetails, // Setting service details
            });
        }
        setPickupDistence(entity.distance)
        setModal6(false);
    };

    // handling the servie category
    const handleServiceCategoryChange = (e: any) => {
        const selectedCategory = e.target.value;
        setServiceCategory(selectedCategory);

        // Reset accident-specific states if the selected category is not 'accident'
        if (selectedCategory !== 'accident') {
            setAccidentOption('');
            setInsuranceAmount('');
        }
    };

    // handling set accident amount
    const handleAccidentOptionChange = (e: any) => {
        const selectedOption = e.target.value;
        setAccidentOption(selectedOption);

        if (selectedOption === 'insurance' && selectedShowroom) {
            // Set the insuranceAmount of the selected showroom
            setInsuranceAmount(selectedShowroom.insurenceAmount?.toString() || '');
        } else if (selectedOption === 'readyPayment') {
            // Reset insuranceAmount if the selected accident option is not 'insurance'
            setInsuranceAmount('');
        }
    };

    // calculating total amount
    useEffect(() => {
        // Calculate the payable amount with insurance
        if (!adjustmentValue) {
            if (selectedEntity?.payableAmount) {
                const payableWithInsurance = selectedEntity.payableAmount - parseFloat(insuranceAmount || '0');
                setTotalAmount(payableWithInsurance);
            } else {
                setTotalAmount(0); // Set to 0 if no payableAmount is available
            }
        }
    }, [selectedEntity, insuranceAmount]);

    // handling the selected vehicle type
    const handleChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedVehicleType(event.target.value);
    };

    // for to day date
    const now = new Date();
    const today = now.toISOString().slice(0, 16);

    // to adjustment value
    const handleAdjustment = () => {
        // Check if selectedEntity is null before accessing its properties
        if (selectedEntity === null) {
            // Handle the case where selectedEntity is null, e.g., show an error or return early
            console.error('Selected entity is null.');
            return;
        }

        // Check if totalAmount is null before performing operations on it
        if (totalAmount === null) {
            // Handle the case where totalAmount is null, e.g., show an error or return early
            console.error('Total amount is null.');
            return;
        }

        if (adjustmentValue === null) {
            const payableWithInsurance = (selectedEntity?.payableAmount ?? 0) - parseFloat(insuranceAmount || '0');
            setTotalAmount(payableWithInsurance);
        } else if (adjustmentValue >= totalAmount) {
            // If the adjustmentValue is greater than totalAmount, set the adjustmentAmount to adjustmentValue
            setTotalAmount(adjustmentValue);
            console.log(totalAmount, adjustmentValue)
            // setAdjustmentValue(null)
            setShowBtn(false)
        } else {
            // If the adjustmentValue is less than totalAmount, ask for confirmation
            setConfirmationVisible(true);
        }
    };

    // handling the baselocation
    const options = sortedBaseLocations.map((location) => ({
        value: location?._id,
        label: `${location.baseLocation.charAt(0).toUpperCase() + location.baseLocation.slice(1)} - ${location.distance !== Number.MAX_SAFE_INTEGER ? `${location.distance.toFixed(2)} km` : 'Distance Unavailable'
            }`,
        latitudeAndLongitude: location?.latitudeAndLongitude,
    }));

    const handleChangeBaseLocation = (selectedOption: any) => {
        if (selectedOption) {
            setSelectedBaseLocation({
                id: selectedOption.value,
                latitudeAndLongitude: selectedOption.latitudeAndLongitude,
            });
        } else {
            setSelectedBaseLocation(null); // Reset if no option is selected
        }
    };

    // handling showroom
    // (safe against showrooms saved without some fields, so one old record can't empty the list)
    const showroomOptions = showrooms
        .filter((showroom: any) => showroom && showroom._id && showroom.name)
        .map((showroom: any) => ({
            value: showroom._id,
            points: showroom.rewardPoints ?? 0,
            label: String(showroom.name).charAt(0).toUpperCase() + String(showroom.name).slice(1),
            latitudeAndLongitude: showroom.latitudeAndLongitude,
            insurenceAmount: showroom.services?.bodyShop?.amount ?? null,
            name: showroom.name,
        }));

    showroomOptions.unshift({
        value: 'Lifting', label: 'Lifting',
        points: 0,
        latitudeAndLongitude: '',
        insurenceAmount: 0,
        name: ''
    })

    const handleChangeShowroom = (selectedOption: any) => {
        if (selectedOption.value === 'Lifting') {
            setIsLifting(true)
            setSelectedShowroom({
            id: "507f1f77bcf86cd799439011", // Use the string ID directly
                latitudeAndLongitude: latitudeAndLongitude,
                name: "Lifting",
               
                insurenceAmount: 0,
            });
        } else if (selectedOption) {
            setIsLifting(false)
            setSelectedShowroom({
                id: selectedOption.value,
                latitudeAndLongitude: selectedOption?.latitudeAndLongitude,
                name: selectedOption.name,
                insurenceAmount: selectedOption.insurenceAmount,
            });
            setRewardAmount(prevAmount =>
                selectedOption?.id !== showroom ? 0 : bookingRewardAmount
            );
        } else {
            setSelectedShowroom(null); // Reset if no option is selected
        }
    };

    // calculating the drive salary
    const calculateDriverSalary = () => {
        if (isLifting) {
            setDriverSalary(0);
            return
        }
        if (!selectedEntity || !selectedServiceType || totalDriverDistence === null) {
            console.error('Missing data for calculation');
            return;
        }

        const matchingService = Array.isArray(selectedEntity.details)
            ? selectedEntity.details.find((detail: any) => detail.serviceType?._id === selectedServiceType?._id)
            : null; // Or handle the case where it's not an array (e.g., provide a fallback)

        if (!matchingService) {
            console.error('No matching service type found');
            return;
        }

        const { basicAmount, kmForBasicAmount, overRideCharge } = matchingService;

        const extraDistance = Math.max(0, totalDriverDistence - kmForBasicAmount);
        const additionalCharge = extraDistance * overRideCharge;
        const calculatedSalary = basicAmount + additionalCharge;

        setDriverSalary(calculatedSalary);
    };

    const handleDistanceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.target.value ? parseFloat(e.target.value) : null;
        setTotalDriverDistence(value);
        calculateDriverSalary();
    };

    useEffect(() => {
        if (totalDriverDistence !== null && selectedServiceType) {
            calculateDriverSalary();
        }
    }, [totalDriverDistence, selectedServiceType, selectedEntity]);

    // updating the amount if the traped location is out side of the road
    useEffect(() => {
        if (trappedLocation === 'outsideOfRoad' && updatedAmount !== null) {
            setTotalAmount(updatedAmount);
        }
    }, [trappedLocation, updatedAmount]);
const validateCreditLimit = (): boolean => {
    // Check if workType is RSAWork and company is selected
    if (workType === 'RSAWork' && selectedCompany) {
        // Check if cash in hand exceeds credit limit
        if (selectedCompany.creditLimitAmount < cashInHand) {
            Swal.fire({
                icon: 'warning',
                title: 'Exceeds credit limit amount',
                text: `Cash in hand (${cashInHand}) exceeds the company's credit limit (${selectedCompany.creditLimitAmount}).`,
                toast: true,
                position: 'top',
                showConfirmButton: false,
                timer: 3000,
                padding: '10px 20px',
            });
            return false; // validation failed
        }
    }
    return true; // validation passed
};
    // handle create booking
    const handleSubmit = async (e: React.FormEvent) => {
        setLoading(true);
        e.preventDefault();
// Check if adjustmentValue exists but wasn't applied
    if (adjustmentValue !== null && showBtn) {
        Swal.fire({
            icon: 'warning',
            title: 'Please apply adjustment value first',
            toast: true,
            position: 'top',
            showConfirmButton: false,
            timer: 3000,
            padding: '10px 20px',
        });
        setLoading(false);
        return;
    }
         // Strict credit limit validation
    if (!validateCreditLimit()) {
        setLoading(false);
        return; // stop form submission
    }

        if (validate()) {

            const data = {
                workType: workType,
            pickupDate: pickupDate ? new Date(pickupDate).toISOString() : null, // Convert to ISO string
                company: selectedCompany?._id ?? '',
                fileNumber: fileNumber,
                location: location,
                latitudeAndLongitude: latitudeAndLongitude,
                baselocation: selectedBaseLocation?.id ?? '',
                ...(isLifting ? {} : { showroom: selectedShowroom?.id ?? '' }),
                ...(rewardAmount > 0 && { rewardAmount: rewardAmount }),
                totalDistence: totalDistance,
                dropoffLocation: selectedShowroom?.name ?? '',
                dropoffLatitudeAndLongitude: selectedShowroom?.latitudeAndLongitude ?? '',
                trapedLocation: trappedLocation,
                updatedAmount: updatedAmount?.toString() ?? '',
                serviceType: selectedServiceType?._id ?? '',
                driver: selectedEntity && drivers.some((driver) => driver?._id === selectedEntity.id) ? selectedEntity.id : undefined,
                provider: selectedEntity && providers.some((provider) => provider?._id === selectedEntity.id) ? selectedEntity.id : undefined,
                payableAmountForDriver: selectedEntity && drivers.some((driver) => driver?._id === selectedEntity.id) ? selectedEntity.payableAmount : undefined,
                payableAmountForProvider: selectedEntity && providers.some((provider) => provider?._id === selectedEntity.id) ? selectedEntity.payableAmount : undefined,
                afterExpenseForDriver: selectedEntity && drivers.some((driver) => driver?._id === selectedEntity.id) ? selectedEntity.afterExpence : undefined,
                afterExpenseForProvider: selectedEntity && providers.some((provider) => provider?._id === selectedEntity.id) ? selectedEntity.afterExpence : undefined,
                pickupDistence: pickupDistence,
                serviceCategory: serviceCategory,
                accidentOption: accidentOption,
                insuranceAmount: insuranceAmount,
                adjustmentValue: adjustmentValue?.toString() ?? '',
                amountWithoutInsurance: selectedEntity?.payableAmount?.toString() ?? '',
                totalAmount: totalAmount?.toString() ?? '',
                totalDriverDistence: totalDriverDistence?.toString() ?? '',
                driverSalary: driverSalary?.toString() ?? '',
                customerName: customerName,
                mob1: mob1,
                mob2: mob2,
                customerVehicleNumber: customerVehicleNumber,
                companyName: selectedCompany?.name ?? '',
                vehicleType: selectedVehicleType,
                brandName: brandName,
                comments: comments,
                status: 'Booking Added',
                bookedBy: `RSA-${role}`,
                dummyEntity: {
                    name: selectedEntity?.name,
                    id: selectedEntity?.id
                },
                dateNow: new Date().toISOString()
            };

            try {
                const response = await axios.post(`${backendUrl}/booking`, data, {
                    headers: {
                        'Content-Type': 'application/json',
                    },
                });

                if (rewardAmount > 0) {
                    await redeemShowroomReward(data.showroom || '', rewardAmount)
                }

                if (response.status === 400 || response.status === 401) {
                    Swal.fire({
                        icon: 'warning',
                        title: response.data.message,
                        toast: true,
                        position: 'top',
                        showConfirmButton: false,
                        timer: 3000,
                        padding: '10px 20px',
                    });
                } else {
                    Swal.fire({
                        icon: 'success',
                        title: 'Booking added successfully',
                        toast: true,
                        position: 'top',
                        showConfirmButton: false,
                        timer: 3000,
                        padding: '10px 20px',
                    });
                }
                navigate('/bookings');
            } catch (error: any) {
                console.log(error)
                if (axios.isAxiosError(error)) {
                    const errorMessage = error?.response?.data?.message || 'An error occurred';
                    console.error('Error creating booking:', errorMessage);

                    Swal.fire({
                        icon: 'error',
                        title: 'Booking Failed',
                        text: errorMessage,
                        toast: true,
                        position: 'top',
                        showConfirmButton: false,
                        timer: 3000,
                        padding: '10px 20px',
                    });

                    setErrors(error?.response?.data || {});
                } else {
                    console.error('Unexpected error:', error);
                    setErrors({ message: 'An unexpected error occurred' });
                }
            } finally {
                setLoading(false);
            }
        }
    }
const formatDateForInput = (dateString: string): string => {
    if (!dateString || typeof dateString !== 'string' || dateString.trim() === '') {
        return '';
    }
    
    try {
        const date = new Date(dateString);
        
        // Check if date is valid
        if (isNaN(date.getTime())) {
            console.warn('Invalid date string:', dateString);
            return '';
        }
        
        // Format to YYYY-MM-DDThh:mm format for datetime-local input
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        const hours = String(date.getHours()).padStart(2, '0');
        const minutes = String(date.getMinutes()).padStart(2, '0');
        
        return `${year}-${month}-${day}T${hours}:${minutes}`;
    } catch (error) {
        console.error('Error formatting date:', error, 'for input:', dateString);
        return '';
    }
};

    // getting booking by id
useEffect(() => {
    if (!uid) {
        console.error('ID is missing or invalid');
        return;
    }

    const fetchBookingById = async () => {
        try {    
        const response = await axios.get(`${backendUrl}/booking/new/${uid}`);
      // Check if response has success flag
            if (!response.data.success) {
                throw new Error(response.data.message || 'Failed to fetch booking');
            }
            
            const data = response.data.booking; // Note: now it's response.data.booking
        
        // Set fields with fallback values
        setBookingRewardAmount(data.rewardAmount || 0)
        setWorkType(data.workType || '');
        setPickupDate(formatDateForInput(data.pickupDate) || '');
                setSelectedCompany(data.company || null);
                setFileNumber(data.fileNumber || '');
                setLocation(data.location || '');
                setLatitudeAndLongitude(data.latitudeAndLongitude || '');
                setSelectedBaseLocation((prev) => {
                    const baseLocationData = {
                        id: data.baselocation?._id,
                        latitudeAndLongitude: data.baselocation?.latitudeAndLongitude
                    }
                    return prev ? { ...prev, ...baseLocationData } : baseLocationData;
                })
                setTotalDistance(data.totalDistance || ''); // Fixed typo in `totalDistance`
                // Update selected showroom state
                setSelectedShowroom((prev) => {
                    const showroomData = {
                        id: data.showroom?._id || '', // Safe access using optional chaining
                        latitudeAndLongitude: data.dropoffLatitudeAndLongitude || '',
                        name: data.dropoffLocation || prev?.name || '', // Retain existing name if not provided
                        insurenceAmount: data.showroom?.services?.bodyShop?.amount, // Ensure the property name matches the expected type
                    };


                    return prev ? { ...prev, ...showroomData } : showroomData;
                });
                setShowroom(data.showroom?._id)
                setTrappedLocation(data.trapedLocation || '');
                setUpdatedAmout(data.updatedAmount || '');
                setSelectedServiceType(data.serviceType || '');
// If service type exists, fetch providers for it
            if (data.serviceType?._id) {
                // Use setTimeout to ensure state is set before fetching
                setTimeout(() => {
                    fetchProvidersByServiceType(data.serviceType._id);
                }, 100);
            }
                if (data.driver) {
                    setSelectedEntity({ id: data.driver?._id, payableAmount: data.payableAmountForDriver, name: data.driver?.name });
                } else if (data.provider) {
                    setSelectedEntity({ id: data.provider?._id, payableAmount: data.payableAmountForProvider, name: data.provider?.name });
                } else {
                    setSelectedEntity({
                        id: 'dummy',
                        name: data.dummyDriverName || data.dummyProviderName,
                        payableAmount: data.totalAmount,
                    });
                }
                setServiceCategory(data.serviceCategory || '');
                setAccidentOption(data.accidentOption || '');
                setInsuranceAmount(data.insuranceAmount || '');
                setTotalDistance(data.totalDistence || '');
                setTrappedLocation(data.trapedLocation || '');
                setUpdatedAmout(data.updatedAmount || '');
                setServiceCategory(data.serviceCategory || '');
                setAdjustmentValue(data.adjustmentValue || '');
                if (data.adjustmentValue) {
                    setTotalAmount(data.adjustmentValue || '');
                } else {
                    setTotalAmount(data.totalAmount || 0);
                }
                setTotalDriverDistence(data.totalDriverDistence || '');
                setDriverSalary(data.driverSalary || '');
                setCustomerName(data.customerName || '');
                setMob1(data.mob1 || '');
                setMob2(data.mob2 || '');
                setCustomerVehicleNumber(data.customerVehicleNumber || '');
                setSelectedVehicleType(data.vehicleType || '');
                setBrandName(data.brandName || '');
                setComments(data.comments || '');
                setComments(data.comments || '');
                setRewardAmount(data.rewardAmount || 0);

            } catch (error) {
            console.error('Error fetching booking data:', error);
            
            // Show user-friendly error message
            if (axios.isAxiosError(error)) {
                if (error.response?.status === 404) {
                    Swal.fire({
                        icon: 'error',
                        title: 'Booking Not Found',
                        text: 'The booking you are trying to edit does not exist or has been deleted.',
                        toast: true,
                        position: 'top',
                        showConfirmButton: false,
                        timer: 3000,
                        padding: '10px 20px',
                    });
                } else {
                    Swal.fire({
                        icon: 'error',
                        title: 'Error',
                        text: error.response?.data?.message || 'Failed to load booking data',
                        toast: true,
                        position: 'top',
                        showConfirmButton: false,
                        timer: 3000,
                        padding: '10px 20px',
                    });
                }
                
                // Navigate back to bookings page only on error
                setTimeout(() => {
                    navigate('/bookings');
                }, 1000);
            }
        }
    };
    
    fetchBookingById();
}, [uid]);

    // handling edit
   const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    if (adjustmentValue !== null && showBtn) {
        Swal.fire({
            icon: 'warning',
            title: 'Please apply adjustment value first',
            toast: true,
            position: 'top',
            showConfirmButton: false,
            timer: 3000,
            padding: '10px 20px',
        });
        setLoading(false);
        return;
    }
    
    if (!validateCreditLimit()) {
        setLoading(false);
        return;
    }
    
    if (validate()) {
  // Create date object for debugging
        let formattedPickupDate = null;
        if (pickupDate && pickupDate.trim() !== '') {
            try {
                const dateObj = new Date(pickupDate);
               formattedPickupDate = dateObj.toISOString();
            } catch (error) {
                console.error('Error parsing pickupDate:', error);
            }
        }
        
        const data: any = {
            workType: workType,
            // Use the safely formatted date
            pickupDate: formattedPickupDate,
            fileNumber: fileNumber,
            location: location,
            latitudeAndLongitude: latitudeAndLongitude,
            baselocation: selectedBaseLocation?.id ?? '',
            ...(rewardAmount > 0 && { rewardAmount: rewardAmount }),
            showroom: selectedShowroom?.id ?? '',
            totalDistence: totalDistance,
            dropoffLocation: selectedShowroom?.name ?? '',
            dropoffLatitudeAndLongitude: selectedShowroom?.latitudeAndLongitude ?? '',
            trapedLocation: trappedLocation,
            updatedAmount: updatedAmount?.toString() ?? '',
            serviceType: selectedServiceType?._id ?? '',
            driver: selectedEntity && drivers.some((driver) => driver?._id === selectedEntity.id) ? selectedEntity.id : undefined,
            provider: selectedEntity && providers.some((provider) => provider?._id === selectedEntity.id) ? selectedEntity.id : undefined,
            payableAmountForDriver: selectedEntity && drivers.some((driver) => driver?._id === selectedEntity.id) ? selectedEntity.payableAmount : undefined,
            payableAmountForProvider: selectedEntity && providers.some((provider) => provider?._id === selectedEntity.id) ? selectedEntity.payableAmount : undefined,
            afterExpenseForDriver: selectedEntity && drivers.some((driver) => driver?._id === selectedEntity.id) ? selectedEntity.afterExpence : undefined,
            afterExpenseForProvider: selectedEntity && providers.some((provider) => provider?._id === selectedEntity.id) ? selectedEntity.afterExpence : undefined,
            pickupDistence: pickupDistence,
            serviceCategory: serviceCategory,
            accidentOption: accidentOption,
            insuranceAmount: insuranceAmount,
            adjustmentValue: adjustmentValue?.toString() ?? '',
            amountWithoutInsurance: selectedEntity?.payableAmount?.toString() ?? '',
            totalAmount: totalAmount?.toString() ?? '',
            totalDriverDistence: totalDriverDistence?.toString() ?? '',
            driverSalary: driverSalary?.toString() ?? '',
            customerName: customerName,
            mob1: mob1,
            mob2: mob2,
            customerVehicleNumber: customerVehicleNumber,
            vehicleType: selectedVehicleType,
            brandName: brandName,
            comments: comments,
            bookedBy: `RSA-${role} `,
        };

        if (selectedCompany?._id) {
            data.company = selectedCompany._id;
        }     
        try {
            const response = await axios.put(`${backendUrl}/booking/${uid}`, data, {
                headers: {
                    'Content-Type': 'application/json',
                },
            });

            // Only the change is deducted (or returned) — the earlier amount was already taken from the showroom
            if (bookingRewardAmount !== rewardAmount) {
                await redeemShowroomReward(data.showroom || '', rewardAmount - (bookingRewardAmount || 0));
                setBookingRewardAmount(rewardAmount);
            }

            Swal.fire({
                icon: 'success',
                title: 'Booking updated successfully',
                toast: true,
                position: 'top',
                showConfirmButton: false,
                timer: 3000,
                padding: '10px 20px',
            });
            
            if (isMessageTrue) {
                navigate('/completedbookings');
            } else {
                navigate('/bookings');
            }
        } catch (error: unknown) {
            // DEBUG: Log the error in detail
            console.error('Full error details:', error);
            
            if (error instanceof AxiosError) {
                console.error('Axios error details:', {
                    message: error.message,
                    response: error.response?.data,
                    status: error.response?.status,
                    headers: error.response?.headers,
                });
                setErrors(error.response?.data || {});
            } else if (error instanceof Error) {
                console.error('Generic error:', error.message);
                setErrors({ message: error.message });
            } else {
                console.error('Unexpected error:', error);
                setErrors({ message: 'An unexpected error occurred' });
            }
            
            // Show error to user
            Swal.fire({
                icon: 'error',
                title: 'Update Failed',
                text: error instanceof AxiosError 
                    ? error.response?.data?.message || error.message 
                    : 'An error occurred',
                toast: true,
                position: 'top',
                showConfirmButton: false,
                timer: 3000,
                padding: '10px 20px',
            });
        } finally {
            setLoading(false);
        }
    }
};
const formatTimeAMPM = (dateString: string): string => {
        if (!dateString) return '';
        
        const date = new Date(dateString);
        let hours = date.getHours();
        let minutes = date.getMinutes();
        const ampm = hours >= 12 ? 'PM' : 'AM';
        
        hours = hours % 12;
        hours = hours ? hours : 12;
        const minutesStr = minutes < 10 ? '0' + minutes : minutes;
        
        return `${hours}:${minutesStr} ${ampm}`;
    };
    // validation for add or update driver
    const validate = (): boolean => {
        const formErrors: Record<string, string> = {};

        // Work type validation
        if (!workType) {
            formErrors.workType = 'Work type is required';
            workTypeRef.current?.focus();
        } else if (workType === 'RSAWork' && !selectedCompany) {
            formErrors.selectedCompany = 'Selected company is required for RSAWork';
            companyRef.current?.focus();

        }

        // File number validation
        if (!fileNumber) {
            formErrors.fileNumber = 'File number is required';
            fileNumberRef.current?.focus();
        }

        // Location validation
        if (!location) {
            formErrors.location = 'Location is required';
            locationRef.current?.focus();
        }

        // Latitude and longitude validation
        if (!latitudeAndLongitude) {
            formErrors.latitudeAndLongitude = 'Latitude and longitude are required';
            latitudeAndLongitudeRef.current?.focus();
        }

        // Base location validation
        if (!selectedBaseLocation) {
            formErrors.selectedBaseLocation = 'Base location is required';
            baselocationRef.current?.focus();
        }

        // Showroom validation
        if (!selectedShowroom) {
            formErrors.selectedShowroom = 'Showroom is required';
            selectedShowroomRef.current?.focus();
        }

        // Total distance validation
        if (!totalDistance) {
            formErrors.totalDistance = 'Total distance is required';
            totalDistanceRef.current?.focus();

        }
  if (!adjustmentValue) {
            formErrors.adjustmentValue = 'Total adjustmentValue is required';
            adjustmentValueRef.current?.focus();

        }
        // Trapped location validation
        // if (!trappedLocation) {
        //     formErrors.trappedLocation = 'Trapped location is required';
        //     trapedLocationRef.current?.focus();
        // }

        // Updated amount validation (conditional)
        if (trappedLocation === 'outsideOfRoad' && !updatedAmount) {
            formErrors.updatedAmount = 'Updated amount is required for outsideOfRoad';
            updatedAmountRef.current?.focus();
        }

        // Service type and other fields validation (conditional)
        if (trappedLocation !== 'outsideOfRoad') {
            if (!selectedServiceType) {
                formErrors.selectedServiceType = 'Service type is required';
                selectedServiceTypeRef.current?.focus();
            }
            if (!selectedEntity) {
                formErrors.selectedEntity = 'Driver is required';
                selectedEndityRef.current?.focus();

            }
            if (!serviceCategory && !isLifting) {
                formErrors.serviceCategory = 'Service category is required';
                serviceCategoryRef.current?.focus();

            }
            if (!totalAmount) {
                formErrors.totalAmount = 'Total amount is required';
                totalAmountRef.current?.focus();
            }
            if (!totalDriverDistence && !isLifting) {
                formErrors.totalDriverDistence = 'Total driver distance is required';
                totalDriverDistenceRef.current?.focus();

            }

            // Accident option validation (nested)
            if (serviceCategory === 'accident') {
                if (!accidentOption) {
                    formErrors.accidentOption = 'Accident option is required';
                    accidentOptionRef.current?.focus();
                } else if (accidentOption === 'both' && !insuranceAmount) {
                    formErrors.insuranceAmount = 'Insurance amount is required for both options';
                    accidentOptionRef.current?.focus();
                }
            }
        }

        // Mobile number 1 validation
        if (!mob1) {
            formErrors.mob1 = 'Mobile number 1 is required';
            mob1Ref.current?.focus();
        }

        // Customer name validation
        if (!customerName) {
            formErrors.customerName = 'Customer name is required';
            customerNameRef.current?.focus();

        }

        // Vehicle type validation
        // if (!selectedVehicleType) {
        //     formErrors.selectedVehicleType = 'Vehicle type is required';
        // }

        // Set errors in the state
        setErrors(formErrors);

        console.log(formErrors)
        Object.keys(formErrors).length === 0 ? null : setLoading(false);
        return Object.keys(formErrors).length === 0;
    };

    const handleRedeemModal = async () => {
        setOpenRedeemModal(true)
    }

    const executeRedeem = async (points: number) => {
        if (!selectedShowroom) return;

        // Validate points
        if (selectedShowroom.rewardPoints <= 0) {
            throw new Error("Insufficient points for redemption");
        }

        const usablePoints = points; // Use the points entered in the modal
        setRewardAmount(usablePoints);
    };

    useEffect(() => {
    fetchCompanies();
    fetchBaselocation();
    fetchShowroom();
    fetchServiceTypes();
}, []); // Empty dependency array - run once on mount

// Handle adjustment value changes
useEffect(() => {
    if (adjustmentValue !== null && adjustmentValue !== undefined && adjustmentValue !== totalAmount) {
        setShowBtn(true);
    } else {
        setShowBtn(false);
    }
}, [adjustmentValue, totalAmount]);

    return (
        <div>
            <form autoComplete="off" className="border border-[#ebedf2] dark:border-[#191e3a] rounded-md p-4 mb-5 bg-white dark:bg-black">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <h6 className="text-lg font-bold mb-5">Booking</h6>
                </div>
                <div className="flex flex-col sm:flex-row">
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-5">
                        {/* work type radio button  */}
                        <div>
                            <label>Work Type</label>
                            <div className="flex items-center space-x-4">
                                <label htmlFor="rsa-work">
                                    <input id="rsa-work" type="radio" name="workType" ref={workTypeRef} value="RSAWork" className="form-radio" checked={workType === 'RSAWork'} onChange={handleWorkTypeChange} />
                                    RSA Work
                                </label>
                                <label htmlFor="payment-work">
                                    <input
                                        id="payment-work"
                                        type="radio"
                                        name="workType"
                                        value="PaymentWork"
                                        className="form-radio"
                                        checked={workType === 'PaymentWork'}
                                        onChange={handleWorkTypeChange}
                                    />
                                    Payment Work
                                </label>
                            </div>
                            {errors.workType && <p className="text-red-500">{errors.workType}</p>}
                        </div>
                        {/* pickup date (optional)  */}
      <div>
            <label htmlFor="pickupDate">
                Pickup Date <span style={{ color: 'red' }}>(optional)
                     {/* Display AM/PM time */}
            {pickupDate && (
                <div style={{ 
                    marginTop: '8px', 
                    color: 'red', 
                    fontSize: '14px' 
                }}>
                    Time: {formatTimeAMPM(pickupDate)}
                </div>
            )}
                </span>
            </label>
            
            <input
                type="datetime-local"
                id="pickupDate"
                value={pickupDate}
                onChange={(e) => setPickupDate(e.target.value)}
                className="form-input"
            />
            
           
        </div>
                        {/* selcect company if the work type is RSAWork  */}
                        {workType === 'RSAWork' && (
                            <div>
                                <label htmlFor="company-select">Choose a Company</label>
                                <select id="company-select" className="form-select" ref={companyRef} value={selectedCompany?._id || ''} onChange={handleCompanyChange}>
                                    <option value="" disabled>
                                        -- Select a company --
                                    </option>
                                    {companies.map((company, index) => (
                                        <option key={index} value={company?._id}>
                                            {company.name.charAt(0).toLocaleUpperCase() + company.name.slice(1)}
                                        </option>
                                    ))}
                                </select>
                                {errors.selectedCompany && <p className="text-red-500">{errors.selectedCompany}</p>}
                            </div>
                        )}
                        {workType === 'RSAWork' && (
                            <div className="mt-4">
                            </div>
                        )}
                        {/* File number  */}
                        <div className="mt-2">
                            <label htmlFor="file-number" className="block font-medium">
                                File Number
                            </label>
                            <input
                                id="file-number"
                                type="text"
                                placeholder="Enter File Number"
                                ref={fileNumberRef}
                                autoComplete="off"
                                className="form-input"
                                value={fileNumber}
                                readOnly={workType === 'PaymentWork'}
                                onChange={(e) => setFileNumber(e.target.value)}
                            />
                            {errors.fileNumber && <p className="text-red-500">{errors.fileNumber}</p>}
                        </div>
                        {/* --------------------------------- */}

                        <div className="mt-2"></div>

                        {/* ---------------------- */}
                        <div className="pb-4 mt-2">
                            <h2 className="text-xl font-semibold text-gray-800 pb-1 relative inline-block">
                                Location Details
                                <span className="absolute bottom-0 left-0 w-full h-0.5 bg-gradient-to-r from-blue-500 to-purple-500"></span>  {/* Gradient underline */}
                            </h2>
                            <p className="text-gray-500 text-sm mt-2">Enter all location-related information</p>
                        </div>

                        <div className="mt-2">
                        </div>

                        {/* Location  */}
                        <div >
                            <label htmlFor="location">Pickup Location</label>
                            <div className={styles.inputContainer}>
                                <input
                                    id="serviceName"
                                    type="text"
                                    autoComplete="off"
                                    ref={locationRef}
                                    value={location}
                                    onChange={(e) => setLocation(e.target.value)}
                                    className={styles.input}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`, '_blank', 'noopener,noreferrer');
                                        }
                                    }}
                                />
                                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`} target="_blank" rel="noopener noreferrer" className={styles.link}>
                                    Search
                                </a>
                            </div>
                            {errors.location && <p className="text-red-500">{errors.location}</p>}
                        </div>
                        {/* latitude and longitude  */}
                        <div>
                            <label htmlFor="latitudeAndLongitude">Latitude and Longitude</label>
                            <input
                                id="latitudeAndLongitude"
                                type="text"
                                placeholder="Enter Latitude and longitude"
                                className="form-input"
                                ref={latitudeAndLongitudeRef}
                                autoComplete="off"
                                value={latitudeAndLongitude}
                                onChange={(e) => setLatitudeAndLongitude(e.target.value)}
                            />
                            {errors?.latitudeAndLongitude && <p className="text-red-500">{errors?.latitudeAndLongitude}</p>}
                        </div>
                        {/* select start location (baselocation) */}
                        <div>
                            <label htmlFor="base-location-select" style={{ display: 'block', marginBottom: '8px' }}>
                                Choose Start Location
                            </label>
                            <Select
                                id="base-location-select"
                                options={options}
                                ref={baselocationRef}
                                onChange={handleChangeBaseLocation}
                                value={selectedBaseLocation ? options.find((option) => option.value === selectedBaseLocation.id) : null}
                                placeholder="Select a base location..."
                                isSearchable={true} // Enables search functionality
                            />
                            {errors.selectedBaseLocation && <p className="text-red-500">{errors.selectedBaseLocation}</p>}
                        </div>
                        {/* all showrooms */}
                        <div>
                            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '10px', justifyContent: 'center' }}>
                                <div style={{ flex: '1' }}>
                                    <label htmlFor="service-center-select" style={{ display: 'block', marginBottom: '8px' }}>
                                        Choose Service Center
                                    </label>
                                    <Select
                                        id="service-center-select"
                                        options={showroomOptions}
                                        ref={selectedShowroomRef}
                                        onChange={handleChangeShowroom}
                                        value={selectedShowroom ? showroomOptions.find((option) => option.value === selectedShowroom.id) : null}
                                        placeholder="Select a service center..."
                                        isSearchable={true}
                                        styles={{
                                            singleValue: (provided, state) => ({
                                                ...provided,
                                                color: state.data.value === 'Lifting' || state.data.name === 'Dummy Showroom' ? '#ef4444' : 'black',
                                            }),
                                            option: (provided, state) => ({
                                                ...provided,
                                                color: state.data.value === 'Lifting' || state.data.name === 'Dummy Showroom' ? '#ef4444' : 'black',
                                                fontWeight: state.data.value === 'Lifting' || state.data.name === 'Dummy Showroom' ? 'bold' : '',
                                            }),
                                        }}
                                        formatOptionLabel={(option) => (
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                                                <div>{option.label}</div>
                                                {option.value !== 'Lifting' && option.name !== 'Dummy Showroom' && (
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                        <span>points: {option?.points || 0}</span>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    />
                                </div>
                                <div style={{ display: 'flex', alignItems: 'flex-end', height: '100%' }}>
                                    <button className="btn btn-success" onClick={handleOpenModal}>
                                        Create Showroom
                                    </button>
                                </div>
                            </div>
                            {errors.selectedShowroom && <p className="text-red-500">{errors.selectedShowroom}</p>}
                        </div>


                        {/* dropoff location  */}
                        <div>
                            <label htmlFor="dropofflocation">Dropoff location</label>
                            <div className="flex">
                                <input
                                    id="dropoffLocation"
                                    type="text"
                                    placeholder=""
                                    className="form-input ltr:rounded-r-none rtl:rounded-l-none"
                                    value={selectedShowroom?.name}
                                    onChange={handleInputChange}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            if (selectedShowroom?.name) {
                                                window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedShowroom.name)}`, '_blank', 'noopener,noreferrer');
                                            } else {
                                                console.warn('Showroom name is not available.');
                                            }
                                        }
                                    }}
                                />
                                <a
                                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedShowroom?.name ?? 'Default Location')}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="btn btn-secondary ltr:rounded-l-none rtl:rounded-r-none"
                                >
                                    search
                                </a>
                            </div>
                        </div>
                        {/* latitude and longitude for the dropoff location  */}
                        <div>
                            <label htmlFor="latitudeAndLongitude">Dropoff Latitude and Longitude</label>
                            <input
                                id="latitudeAndLongitude"
                                type="text"
                                placeholder="Enter Latitude and longitude"
                                className="form-input"
                                autoComplete="off"
                                value={selectedShowroom?.latitudeAndLongitude}
                                onChange={handleLatitudeAndLongitudeChange}
                            />
                        </div>
                        <div className="pb-4 mt-2">
                            <h2 className="text-xl font-semibold text-gray-800 pb-1 relative inline-block">
                                Service Details
                                <span className="absolute bottom-0 left-0 w-full h-0.5 bg-gradient-to-r from-blue-500 to-purple-500"></span>  {/* Gradient underline */}
                            </h2>
                            <p className="text-gray-500 text-sm mt-2">Enter all Service-related information</p>
                        </div>
                        <div className="mt-2">
                        </div>
                        {/* Total distance  */}
                        <div>
                            <label htmlFor="totalDistance">Total distance (KM)</label>
                            <div className="flex">
                                <a
                                    href={`https://www.google.com/maps/dir/?api=1&origin=${baseLat},${baseLng}&destination=${baseLat},${baseLng}&waypoints=${pickupLat},${pickupLng}|${showroomLat},${showroomLng}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="btn btn-info ltr:rounded-r-none rtl:rounded-l-none"
                                >
                                    <GiPathDistance size={20} />
                                </a>
                                <input
                                    id="totalDistance"
                                    type="number"
                                    ref={totalDistanceRef}
                                    onChange={(e) => setTotalDistance(e.target.value)}
                                    value={totalDistance}
                                    placeholder="Enter total distance"
                                    onWheel={(e) => e.preventDefault()}
                                    className="form-input ltr:rounded-l-none rtl:rounded-r-none"
                                />
                            </div>
                            {errors.totalDistance && <p className="text-red-500">{errors.totalDistance}</p>}
                        </div>
                        {/* traped location  */}
                        <div>
                            <p>Trapped Location</p>
                            <label>
                                <input type="radio" ref={trapedLocationRef} name="trappedLocation" value="onRoad" className="form-radio" checked={trappedLocation === 'onRoad'} onChange={handleTrappedLocationChange} />
                                On Road
                            </label>
                            <label>
                                <input type="radio" ref={trapedLocationRef} name="trappedLocation" value="inHouse" className="form-radio" checked={trappedLocation === 'inHouse'} onChange={handleTrappedLocationChange} />
                                In House
                            </label>
                            <label>
                                <input
                                    type="radio"
                                    name="trappedLocation"
                                    value="outsideOfRoad"
                                    ref={trapedLocationRef}
                                    className="form-radio"
                                    checked={trappedLocation === 'outsideOfRoad'}
                                    onChange={handleTrappedLocationChange}
                                />
                                <span style={{ color: 'red' }}>Outside of the Road</span>
                            </label>
                            {/* {errors.trappedLocation && <p className="text-red-500">{errors.trappedLocation}</p>} */}
                        </div>
                        {/* adjust value for the  outside of the road  */}
                        {trappedLocation === 'outsideOfRoad' && (
                            <div>
                                <label htmlFor="outsideRoadDetails">Update Amount</label>
                                <input
                                    id="updatedAmount"
                                    type="number"
                                    onWheel={(e) => e.preventDefault()}
                                    placeholder="Enter updated amount"
                                    className="form-input"
                                    ref={updatedAmountRef}
                                    autoComplete="off"
                                    value={updatedAmount ?? ''}
                                    onChange={(e) => setUpdatedAmout(e.target.value ? parseFloat(e.target.value) : null)}
                                />
                                {errors.updatedAmount && <p className="text-red-500">{errors.updatedAmount}</p>}
                            </div>
                        )}
                        {/* maping service type */}
                        {trappedLocation !== 'outsideOfRoad' && (
                            <div>
                                <div style={{ flex: '1' }}>
                                    <label htmlFor="serviceType">Choose service type</label>
                                    <select id="serviceType" className="form-select" ref={selectedServiceTypeRef} value={selectedServiceType?._id || ''} onChange={handleServiceTypeChange}>
                                        <option value="" disabled>
                                            -- Select a service type --
                                        </option>
                                        {serviceTypes.map((item) => (
                                            <option key={item?._id} value={item?._id}>
                                                {item.serviceName.charAt(0).toUpperCase() + item.serviceName.slice(1)}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                {errors.selectedServiceType && <p className="text-red-500">{errors.selectedServiceType}</p>}

                                <div style={{ flex: '1' }}>
                                    <button
                                        type="button"
                                        className={`btn w-full mt-2 ${selectedEntity ? 'btn-success' : 'btn-primary'}`}
                                        onClick={openDriverModal}
                                        disabled={driverLoader}
                                    >
                                        {driverLoader ? (
                                            <div role="status">
                                                <svg aria-hidden="true" className="w-8 h-8 text-gray-200 animate-spin dark:text-gray-600 fill-blue-600" viewBox="0 0 100 101" fill="none" xmlns="http://www.w3.org/2000/svg">
                                                    <path d="M100 50.5908C100 78.2051 77.6142 100.591 50 100.591C22.3858 100.591 0 78.2051 0 50.5908C0 22.9766 22.3858 0.59082 50 0.59082C77.6142 0.59082 100 22.9766 100 50.5908ZM9.08144 50.5908C9.08144 73.1895 27.4013 91.5094 50 91.5094C72.5987 91.5094 90.9186 73.1895 90.9186 50.5908C90.9186 27.9921 72.5987 9.67226 50 9.67226C27.4013 9.67226 9.08144 27.9921 9.08144 50.5908Z" fill="currentColor" />
                                                    <path d="M93.9676 39.0409C96.393 38.4038 97.8624 35.9116 97.0079 33.5539C95.2932 28.8227 92.871 24.3692 89.8167 20.348C85.8452 15.1192 80.8826 10.7238 75.2124 7.41289C69.5422 4.10194 63.2754 1.94025 56.7698 1.05124C51.7666 0.367541 46.6976 0.446843 41.7345 1.27873C39.2613 1.69328 37.813 4.19778 38.4501 6.62326C39.0873 9.04874 41.5694 10.4717 44.0505 10.1071C47.8511 9.54855 51.7191 9.52689 55.5402 10.0491C60.8642 10.7766 65.9928 12.5457 70.6331 15.2552C75.2735 17.9648 79.3347 21.5619 82.5849 25.841C84.9175 28.9121 86.7997 32.2913 88.1811 35.8758C89.083 38.2158 91.5421 39.6781 93.9676 39.0409Z" fill="currentFill" />
                                                </svg>
                                                <span className="sr-only">Loading...</span>
                                            </div>
                                        ) : selectedEntity && selectedEntity.name ? (
                                            <p ref={selectedEndityRef}>{selectedEntity.name}</p>
                                        ) : (
                                            <p>Select Driver</p>
                                        )}
                                    </button>
                                </div>
                                {errors.selectedEntity && <p className="text-red-500">{errors.selectedEntity}</p>}
                            </div>
                        )}

                        {/* service type  */}

                        {/* Service Type Radio Buttons */}
                    </div>
                </div>
                {selectedEntity && !isLifting && (
                    <div className={`${styles.serviceCategory} my-4`}>
                        <label>Service Category</label>
                        <div>
                            <label>
                                <input
                                    type="radio"
                                    name="serviceType"
                                    className="form-radio"
                                    ref={serviceCategoryRef}
                                    value="serviceCenter"
                                    checked={serviceCategory === 'serviceCenter'}
                                    onChange={handleServiceCategoryChange}
                                />
                                Service Center
                            </label>
                            <label>
                                <input type="radio" ref={serviceCategoryRef} name="serviceType" className="form-radio" value="accident" checked={serviceCategory === 'accident'} onChange={handleServiceCategoryChange} />
                                Accident
                            </label>
                            {/* Accident Options */}
                            <div className="ml-3">
                                {serviceCategory === 'accident' && (
                                    <div style={{ background: '#9a9996', borderRadius: '10px', padding: '10px' }}>
                                        <label>Accident Options</label>
                                        <div>
                                            <label>
                                                <input
                                                    type="radio"
                                                    name="accidentOption"
                                                    className="form-radio"
                                                    ref={accidentOptionRef}
                                                    value="insurance"
                                                    checked={accidentOption === 'insurance'}
                                                    onChange={handleAccidentOptionChange}
                                                />
                                                Insurance
                                            </label>

                                            <label>
                                                <input
                                                    type="radio"
                                                    className="form-radio"
                                                    name="accidentOption"
                                                    value="readyPayment"
                                                    checked={accidentOption === 'readyPayment'}
                                                    onChange={handleAccidentOptionChange}
                                                />
                                                Ready Payment
                                            </label>
                                            <label>
                                                <input
                                                    type="radio"
                                                    className="form-radio"
                                                    name="accidentOption"
                                                    value="both"
                                                    checked={accidentOption === 'both'}
                                                    onChange={handleAccidentOptionChange}
                                                />
                                                Both
                                            </label>
                                            {/* Insurance Amount Input */}
                                            {accidentOption === 'both' && (
                                                <div className="ml-3" style={{ background: '#ffbe91', borderRadius: '10px', padding: '10px' }}>
                                                    <label htmlFor="insuranceAmount">Insurance Amount</label>
                                                    <input
                                                        style={{ width: '210px' }}
                                                        id="insuranceAmount"
                                                        type="number"
                                                        onWheel={(e) => e.preventDefault()}
                                                        placeholder="Enter Insurance Amount"
                                                        className="form-input"
                                                        value={insuranceAmount}
                                                        onChange={(e) => setInsuranceAmount(e.target.value)}
                                                    />
                                                    {errors.insuranceAmount && <p className="text-red-500">{errors.insuranceAmount}</p>}
                                                </div>
                                            )}
                                            {errors.accidentOption && <p className="text-red-500">{errors.accidentOption}</p>}
                                        </div>
                                    </div>
                                )}
                            </div>
                            <label>
                                <input type="radio" name="serviceType" ref={serviceCategoryRef} className="form-radio" value="showroom" checked={serviceCategory === 'showroom'} onChange={handleServiceCategoryChange} />
                                Showroom
                            </label>
                            <label>
                                <input type="radio" ref={serviceCategoryRef} className="form-radio" name="serviceType" value="lifting" checked={serviceCategory === 'lifting'} onChange={handleServiceCategoryChange} />
                                Lifting
                            </label>
                            {errors.serviceCategory && <p className="text-red-500">{errors.serviceCategory}</p>}
                        </div>

                        <div className={styles.adustmentDiv}>
                            <h2 className="text-danger" style={{ fontSize: 'large', fontWeight: '600' }}>
                                Adjustment Value
                            </h2>
                            <input
                                id="adjustmentValue"
                                type="number"
                                 ref={adjustmentValueRef}
                                className="form-input"
                                onWheel={(e) => e.preventDefault()}
                                value={adjustmentValue ?? ''}
                                onChange={(e) => setAdjustmentValue(e.target.value ? parseFloat(e.target.value) : null)}
                            />
                            {
                                showBtn && <button type="button" className="btn btn-success" onClick={handleAdjustment}>
                                    Apply
                                </button>
                            }
                             {errors.adjustmentValue && <p className="text-red-500">{errors.adjustmentValue}</p>}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '20px' }}>
                            <div>
                                <p>Total amount without insurance</p> <h4 style={{ fontSize: 'x-large' }}>₹{selectedEntity?.payableAmount || 0}</h4>
                            </div>
                            <div>
                                {
                                    serviceCategory === 'accident' && (accidentOption === 'both' || accidentOption === 'insurance') ? (
                                        <>
                                            <label>Insurance Amount</label>
                                            <input
                                                style={{ width: '210px' }}
                                                id="insuranceAmount"
                                                type="number"
                                                onWheel={(e) => e.preventDefault()}
                                                placeholder="Enter Insurance Amount"
                                                className="form-input my-0"
                                                value={insuranceAmount}
                                                onChange={(e) => setInsuranceAmount(e.target.value)}
                                            />
                                            {errors.insuranceAmount && <p className="text-red-500">{errors.insuranceAmount}</p>}
                                        </>
                                    ) : (
                                        <>
                                            <p>Insurance Amount</p>
                                            <h4 style={{ fontSize: 'x-large' }}>₹{insuranceAmount || 0}</h4>
                                        </>
                                    )
                                }
                            </div>
                            <div>
                                <p ref={totalAmountRef}>Payable Amount (with insurance)</p>
                                <h4 style={{ fontSize: 'x-large', color: 'blue' }} className='flex items-center justify-center gap-2'>
                                    ₹{totalAmount !== null ? totalAmount : 0}
                                    {
                                        selectedShowroom?.id !== showroom && (!rewardAmount) && (
                                            <button className='btn btn-primary' type='button' onClick={handleRedeemModal}>Redeem Point</button>
                                        )
                                    }
                                </h4>
                            </div>
                            {
                                rewardAmount > 0 && (
                                    <div>
                                        <p ref={totalAmountRef}>Payable Amount (with reward points)</p> <h4 style={{ fontSize: 'x-large', color: 'blue' }}> ₹{totalAmount !== null ? totalAmount - rewardAmount : 0}</h4>
                                    </div>
                                )
                            }
                        </div>
                    </div>
                )}
                {isLifting && (
                    <div>
                        <label htmlFor="totalDriverDistence">Payable Amount</label>
                        <input
                            id="PayableAmount"
                            type="number"
                            placeholder="Enter Payable Amount"
                            className="form-input"
                            value={totalAmount || 0}
                            onChange={(e) => setTotalAmount(+e.target.value)}
                        />
                        {errors.totalDriverDistence && <p className="text-red-500">{errors.totalDriverDistence}</p>}
                    </div>
                )}

                <div className="flex flex-col sm:flex-row mt-3">
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-5">
                        {trappedLocation !== 'outsideOfRoad' && (
                            <div>
                                <label htmlFor="totalDriverDistence">Total Driver Distence</label>
                                <input
                                    id="totalDriverDistence"
                                    type="number"
                                    ref={totalDriverDistenceRef}
                                    onWheel={(e) => e.preventDefault()}
                                    placeholder="Enter Total driver distence"
                                    className="form-input"
                                    value={totalDriverDistence ?? ''}
                                    onChange={handleDistanceChange}
                                />
                                {errors.totalDriverDistence && <p className="text-red-500">{errors.totalDriverDistence}</p>}
                            </div>
                        )}
                        {totalDriverDistence && (
                            <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: '7px' }}>
                                {
                                    selectedEntity?.id === "dummy" ? <>
                                        <h2 style={{ fontSize: 'x-large' }} className='flex items-center '>
                                            <span className='w-full'>{selectedEntity?.name} salary is : ₹</span>
                                            <input
                                                type="number"
                                                value={driverSalary === null || driverSalary === undefined ? '' : driverSalary}
                                                onChange={(e) => setDriverSalary(e.target.value === '' ? null : Number(e.target.value))}
                                                placeholder="Enter Driver Salary"
                                                className="p-3 h-8 text-sm w-auto ml-2 border border-blue-500 rounded-md focus:outline-none focus:ring-0 focus:border-blue-600 transition-shadow"
                                            />
                                        </h2>
                                    </>
                                        : <>
                                            <div style={{ fontSize: 'x-large' }} className='flex item-center justify-center'>
                                                <span className='pt-1.5'>Driver salary is ₹:</span>
                                                <input
                                                    type="number"
                                                    className='border rounded-md w-24 pl-1'
                                                    value={driverSalary === null || driverSalary === undefined ? '' : driverSalary}
                                                    onChange={(e) => setDriverSalary(e.target.value === '' ? null : Number(e.target.value))}
                                                />
                                            </div>
                                        </>
                                }

                            </div>
                        )}
                        {!totalDriverDistence && (
                            <div className="mt-4">
                            </div>
                        )}
                        <div className="pb-4 mt-4">
                            <h2 className="text-xl font-semibold text-gray-800 pb-1 relative inline-block">
                                Customer Details
                                <span className="absolute bottom-0 left-0 w-full h-0.5 bg-gradient-to-r from-blue-500 to-purple-500"></span>  {/* Gradient underline */}
                            </h2>
                            <p className="text-gray-500 text-sm mt-2">Enter all Customer-related information</p>
                        </div>  <div className="mt-2">
                        </div>
                        <div>
                            <label htmlFor="customerName">Customer Name</label>
                            <input id="customerName" ref={customerNameRef} type="text" placeholder="Enter customer name" className="form-input" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                            {errors.customerName && <p className="text-red-500">{errors.customerName}</p>}
                        </div>
                        <div>
                            <label htmlFor="mobileNumber1">Mobile number 1</label>
                            <input id="mobileNumber1" ref={mob1Ref} type="tel" placeholder="Enter Mobile number" className="form-input" value={mob1} onChange={(e) => setMob1(e.target.value)} />
                            {errors.mob1 && <p className="text-red-500">{errors.mob1}</p>}
                        </div>
                        <div>
                            <label htmlFor="mobileNumber2">Mobile number 2</label>
                            <input id="mobileNumber2" type="tel" placeholder="Enter Mobile number" className="form-input" value={mob2} onChange={(e) => setMob2(e.target.value)} />
                        </div>
                        <div>
                            <label htmlFor="customerVehicleNumber">Customer vehicle number</label>
                            <input
                                id="customerVehicleNumber"
                                type="text"
                                placeholder="Enter vehicle number"
                                className="form-input"
                                value={customerVehicleNumber}
                                onChange={(e) => setCustomerVehicleNumber(e.target.value)}
                            />
                        </div>
                       
                        <div>
                            <label htmlFor="brandName">Brand name </label>
                            <input id="brandName" type="text" placeholder="Enter brand name" className="form-input" value={brandName} onChange={(e) => setBrandName(e.target.value)} />
                        </div>
                        <div>
                            <label htmlFor="comments">Comments </label>
                            <textarea id="brandName" className="form-input" value={comments} onChange={(e) => setComments(e.target.value)} />
                        </div>
                        <div className="sm:col-span-2">
                            {uid ? (
                                <button
                                    type="button"
                                    className="btn btn-info mt-5 flex items-center justify-center gap-2"
                                    onClick={handleUpdate}
                                    disabled={loading}
                                >
                                    {loading ? (
                                        <>
                                            <svg
                                                className="animate-spin h-5 w-5 text-white"
                                                xmlns="http://www.w3.org/2000/svg"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                            >
                                                <circle
                                                    className="opacity-25"
                                                    cx="12"
                                                    cy="12"
                                                    r="10"
                                                    stroke="currentColor"
                                                    strokeWidth="4"
                                                />
                                                <path
                                                    className="opacity-75"
                                                    fill="currentColor"
                                                    d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
                                                />
                                            </svg>
                                            Updating...
                                        </>
                                    ) : (
                                        "Update"
                                    )}
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    className="btn btn-success mt-5 flex items-center justify-center gap-2"
                                    onClick={handleSubmit}
                                    disabled={loading}
                                >
                                    {loading ? (
                                        <>
                                            <svg
                                                className="animate-spin h-5 w-5 text-white"
                                                xmlns="http://www.w3.org/2000/svg"
                                                fill="none"
                                                viewBox="0 0 24 24"
                                            >
                                                <circle
                                                    className="opacity-25"
                                                    cx="12"
                                                    cy="12"
                                                    r="10"
                                                    stroke="currentColor"
                                                    strokeWidth="4"
                                                />
                                                <path
                                                    className="opacity-75"
                                                    fill="currentColor"
                                                    d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
                                                />
                                            </svg>
                                            Saving...
                                        </>
                                    ) : (
                                        "Save"
                                    )}
                                </button>
                            )}
                        </div>

                    </div>
                </div>
            </form>
            {/* modal for redeem showroom points */}
            <ReddemModal
                open={openRedeemModal}
                close={() => setOpenRedeemModal(false)}
                showroom={showrooms.find((showroom) => selectedShowroom?.id === showroom._id)}
                onRedeem={executeRedeem}
            />
            {/* modal for creating showroom  */}
            <ShowroomCreate isOpen={modal2} onClose={handleCloseModal} />
            {/* modal for select driver and provider  */}
            <Transition appear show={modal6} as={Fragment}>
                <Dialog as="div" open={modal6} onClose={() => setModal6(false)}>
                    <TransitionChild as={Fragment} enter="ease-out duration-300" enterFrom="opacity-0" enterTo="opacity-100" leave="ease-in duration-200" leaveFrom="opacity-100" leaveTo="opacity-0">
                        <div className="fixed inset-0" />
                    </TransitionChild>
                    <div className="fixed inset-0 bg-[black]/60 z-[999]">
                        <div className="flex items-start justify-center min-h-screen px-4">
                            <TransitionChild
                                as={Fragment}
                                enter="ease-out duration-300"
                                enterFrom="opacity-0 scale-95"
                                enterTo="opacity-100 scale-100"
                                leave="ease-in duration-200"
                                leaveFrom="opacity-100 scale-100"
                                leaveTo="opacity-0 scale-95"
                            >
                                <DialogPanel className="panel border-0 p-0 rounded-lg overflow-hidden w-full max-w-5xl my-8 text-black dark:text-white-dark">
                                    {/* Header */}
                                    <div className="flex bg-[#fbfbfb] dark:bg-[#121c2c] items-center justify-between px-5 py-3">
                                        <h5 className="font-bold text-lg">Select Driver</h5>
                                        <button onClick={closeDriverModal} type="button" className="text-white-dark hover:text-dark">
                                            <IoIosCloseCircleOutline />
                                        </button>
                                    </div>

                                    {/* Main Content with Fixed Height */}
                                    <div className="p-5 h-[500px] flex flex-col">


<div className="mt-4">
  <button
    type="button"
    className="btn btn-primary mb-4"
    onClick={() => setShowMap(!showMap)}
  >
    {showMap ? 'Hide Map' : 'Show Map View'}
  </button>

  {showMap && (
    <RouteBookingMap
      pickupLocation={
        latitudeAndLongitude 
          ? (() => {
              const coords = parseLatLng(latitudeAndLongitude);
              return coords ? { 
                ...coords, 
                name: location || 'Pickup Location', 
                type: 'pickup' as const 
              } : null;
            })()
          : null
      }
      drivers={drivers}
      providers={providers}
    />
  )}
</div>

                                        {/* Scrollable Table */}
                                        <div className="dark:text-white-dark/70 text-base font-medium text-[#1f2937] flex-grow overflow-y-auto">
                                            <div className="table-responsive">
                                                <table className="table-hover w-full">
                                                    <thead>
                                                        <tr className="!bg-transparent dark:!bg-transparent">
                                                            <th>
                                                                <p style={{ fontWeight: 'bold' }}>Name</p>
                                                            </th>
                                                            <th>
                                                                <p style={{ fontWeight: 'bold' }}>Pickup Distance</p>
                                                            </th>
                                                            <th>
                                                                <p style={{ fontWeight: 'bold' }}>Payable Amount</p>
                                                            </th>
                                                            <th>
                                                                <p style={{ fontWeight: 'bold' }}>Profit</p>
                                                            </th>
                                                            <th>
                                                                <p style={{ fontWeight: 'bold' }}>Leave Status</p>
                                                            </th>
                                                            <th>
                                                                <p style={{ fontWeight: 'bold' }}>Current Status</p>
                                                            </th>
                                                            <th>
                                                                <p style={{ fontWeight: 'bold' }}>Select</p>
                                                            </th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {/* Dummy Driver Row */}
                                                        <tr>
                                                            <td>
                                                                <div className="whitespace-nowrap font-bold text-red-500">Dummy Driver</div>
                                                            </td>
                                                            <td>Location</td>
                                                            <td style={{ color: 'green' }}>{PayableAmount || "N/A"}</td>
                                                            <td style={{ color: 'blue' }}>{afterExpence || "N/A"}</td>

                                                            <td style={{ color: 'blue' }}>---------</td> {/*Leave Status*/}
                                                            <td style={{ color: 'blue' }}>---------</td> {/*Current Status*/}

                                                            <td className="text-center">
                                                                <button
                                                                    className="btn btn-danger"
                                                                    onClick={() =>
                                                                        handleSelect({
                                                                            name: 'Dummy Driver',
                                                                            _id: 'dummy',
                                                                            vehicle: {}, // Mark this as a driver by providing an empty vehicle object or desired details
                                                                        })
                                                                    }
                                                                >
                                                                    <IconPlus />
                                                                </button>
                                                            </td>
                                                        </tr>
                                                        <tr>
                                                            <td>
                                                                <div className="whitespace-nowrap font-bold text-red-500">Dummy Provider</div>
                                                            </td>
                                                            <td>Location</td>
                                                            <td style={{ color: 'green' }}>{PayableAmount || "N/A"}</td>
                                                            <td style={{ color: 'blue' }}>{afterExpence || "N/A"}</td>

                                                            <td style={{ color: 'blue' }}>---------</td> {/*Leave Status*/}
                                                            <td style={{ color: 'blue' }}>---------</td> {/*Current Status*/}

                                                            <td className="text-center">
                                                                <button
                                                                    className="btn btn-danger"
                                                                    onClick={() =>
                                                                        handleSelect({
                                                                            name: 'Dummy Provider',
                                                                            _id: 'dummy',
                                                                            vehicle: {}, // Mark this as a driver by providing an empty vehicle object or desired details
                                                                        })
                                                                    }
                                                                >
                                                                    <IconPlus />
                                                                </button>
                                                            </td>
                                                        </tr>
                                                        {drivers.map((data) => (
                                                            <tr key={data?._id}>
                                                                <td>
                                                                    <div className="whitespace-nowrap">{data?.name}</div>
                                                                </td>
                                                                <td>{
                                                                    data?.distance || "Distance not available"
                                                                }</td>
                                                                {/* <td>Location</td> */}
                                                                <td style={{ color: 'green' }}>{PayableAmount}</td>
                                                                <td style={{ color: 'blue' }}>{afterExpence}</td>
<td
  style={{
    color: data?.isLeave ? "red" : "green",
    fontWeight: "600",
  }}
>
  {data?.isLeave ? "Leave" : "Available"}
</td>
                                                                <td style={{ color: 'blue' }}>{data?.status}</td> {/*Current Status*/}
                                                                <td className="text-center">
                                                                    <button className="btn btn-success" onClick={() => handleSelect(data)}>
                                                                        <IconPlus />
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                        {providers?.map((data) => (
                                                            <tr key={data?._id}>
                                                                <td>
                                                                    <div className="whitespace-nowrap" style={{ color: 'blue' }}>
                                                                        {data?.name}
                                                                    </div>
                                                                </td>
                                                                <td>location</td>
                                                                <td style={{ color: 'green' }}>{PayableAmount}</td>
                                                                <td style={{ color: 'blue' }}>{afterExpence}</td>{' '}
                                                                <td style={{ color: 'blue' }}>---------</td> {/*Leave Status*/}
                                                                <td style={{ color: 'blue' }}>---------</td> {/*Current Status*/}
                                                                <td className="text-right">
                                                                    <button className="btn btn-success" onClick={() => handleSelect(data)}>
                                                                        <IconPlus />
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>

                                        {/* Footer */}
                                        <div className="flex justify-end items-center mt-4">
                                            <button onClick={closeDriverModal} type="button" className="btn btn-outline-danger">
                                                Discard
                                            </button>
                                        </div>
                                    </div>
                                </DialogPanel>
                            </TransitionChild>
                        </div>
                    </div>
                </Dialog>
            </Transition>
            {/* // opening modal for delete confirmation  */}
            <ConfirmationModal
                isVisible={confirmationVisible}
                onConfirm={() => {
                    setTotalAmount(adjustmentValue);
                    setConfirmationVisible(false);
                }}
                onCancel={() => setConfirmationVisible(false)}
            />
        </div>
    );
};

export default BookingAdd;