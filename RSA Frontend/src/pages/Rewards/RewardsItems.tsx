import IconFile from '../../components/Icon/IconFile'
import Dropdown from '../../components/Dropdown'
import { useSelector } from 'react-redux'
import { IRootState } from '../../store'
import IconCaretDown from '../../components/Icon/IconCaretDown'
import { Dialog, DialogPanel, Transition, TransitionChild } from '@headlessui/react';
import { useState, Fragment, useEffect } from 'react';
import RewardForm, { FormState, Reward } from './RewardForm'
import { axiosInstance as axios, BASE_URL } from '../../config/axiosConfig'
import Swal from 'sweetalert2'
import IconStar from '../../components/Icon/IconStar'
import IconTrashLines from '../../components/Icon/IconTrashLines';
import IconPencil from '../../components/Icon/IconPencil';
import { CLOUD_IMAGE } from '../../constants/status'
import { getImageUrl } from '../../utils/imageUrl';


import { useListControls, ListToolbar, Pager } from '../../components/ui/ListControls';
export const REWAR_CATEGORYS = {
  Staff: "Staff",
  Showroom: "Showroom",
  ShowroomStaff: "Service Centre",
  Driver: "Driver",
  Executive: "Marketing Executive",
}

function RewardsItem() {

  const [modalOpen, setModalOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [rewardCategory, setRewardCategory] = useState<string>('');
  const [rewards, setRewards] = useState<Reward[]>([]);
  const lc = useListControls(rewards, { search: (r: any) => [r.name, r.description, r.category], pageSize: 24, storageKey: 'reward-items' });
  const [rewardToEdit, setRewardToEdit] = useState<Reward | null>(null);

  const isRtl = useSelector((state: IRootState) => state.themeConfig.rtlClass) === 'rtl' ? true : false;

  //Fetch All rewards
  const fetchRewards = async () => {
    const params: { rewardFor?: string } = {};

    if (rewardCategory) {
      params.rewardFor = rewardCategory;
    }

    const response = await axios.get(`${BASE_URL}/reward`, { params });

    setRewards(response.data);
  };

  // Handle adding a new reward
  const handleAddReward = async (newReward: FormState) => {
    const { description, image, pointsRequired, name, category: rewardFor, stock, price } = newReward;

    try {
      const formData = new FormData();
      formData.append('name', name);
      formData.append('price', price);
      formData.append('description', description);
      formData.append('pointsRequired', pointsRequired);
      formData.append('stock', stock);
      formData.append('rewardFor', rewardFor);
      if (image) formData.append('image', image);

      const response = await axios.post(`${BASE_URL}/reward`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      if (response.status === 201) {
        fetchRewards()
        Swal.fire({
          icon: 'success',
          title: 'Success!',
          text: 'Reward added successfully.',
        });
      }
    } catch (error: any) {
      console.error('Error adding reward:', error);
      Swal.fire({
        icon: 'error',
        title: 'Error!',
        text: error.response?.data?.message || 'Failed to add reward. Please try again.',
      });
    }
  };

  // Handle updating an existing reward
  const handleUpdateReward = async (updatedReward: FormState, id?: number) => {
    // setRewards(rewards.map((reward) => (reward._id === rewardToEdit?._id ? { ...reward, ...updatedReward } : reward)));
    const { description, image, pointsRequired, name, category: rewardFor, stock, price } = updatedReward;
    try {

      const formData = new FormData();
      formData.append('name', name || "");
      formData.append('price', price);
      formData.append('description', description);
      formData.append('pointsRequired', pointsRequired);
      formData.append('stock', stock);
      formData.append('rewardFor', rewardFor);
      if (image) formData.append('image', image);

      const response = await axios.put(`${BASE_URL}/reward/${id}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      if (response.status === 200) {
        fetchRewards()
        Swal.fire({
          icon: 'success',
          title: 'Success!',
          text: 'Reward updated successfully.',
        });
      }
    } catch (error: any) {
      console.error('Error updated reward:', error);
      Swal.fire({
        icon: 'error',
        title: 'Error!',
        text: error.response?.data?.message || 'Failed to updated reward. Please try again.',
      });
    }
  };

  const handleDeleteReward = async (_id: number) => {
    // Confirmation dialog
    const result = await Swal.fire({
      title: 'Are you sure?',
      text: "You won't be able to revert this!",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: 'Yes, delete it!',
      cancelButtonText: 'No, cancel',
      reverseButtons: true
    });

    if (!result.isConfirmed) return;

    try {
      // Show loading indicator
      Swal.fire({
        title: 'Deleting...',
        html: 'Please wait while we delete the reward',
        allowOutsideClick: false,
        didOpen: () => {
          Swal.showLoading();
        }
      });

      const response = await axios.delete(`${BASE_URL}/reward/${_id}`);

      if (response.status === 200) {
        await Swal.fire({
          icon: 'success',
          title: 'Deleted!',
          text: 'Reward has been deleted.',
          timer: 2000,
          showConfirmButton: false
        });
        fetchRewards();
      }
    } catch (error: any) {
      console.error('Error deleting reward:', error);
      await Swal.fire({
        icon: 'error',
        title: 'Error!',
        text: error.response?.data?.message || 'Failed to delete reward. Please try again.',
      });
    }
  };

  // Open edit modal with reward data
  const openEditModal = (reward: Reward) => {
    setRewardToEdit(reward);
    setIsEditMode(true);
    setModalOpen(true);
  };

  // Close modal and reset form
  const closeModal = () => {
    setModalOpen(false);
    setIsEditMode(false);
    setRewardToEdit(null);
  };

  // Handle category change
  const handleCategoryChange = (category: string) => {
    setRewardCategory(category); // Update the state with the selected category
  };

  useEffect(() => {
    fetchRewards()
  }, [rewardCategory])

  return (
    <div className="grid xl:grid-cols-1 gap-6 grid-cols-1">
      <div className="panel">
        <div className='w-full flex justify-center items-center'>
          <div className=" mb-5 w-1/2">
            <h5 className="font-semibold text-lg dark:text-white-light">Rewards</h5>
          </div>
          <div className="w-1/2 flex md:items-center justify-end md:flex-row flex-col mb-4.5 gap-5">
            <div className="flex items-center flex-wrap">
              <button type="button" className="btn btn-primary btn-sm m-1" onClick={() => setModalOpen(true)}>
                <IconFile className="w-5 h-5 ltr:mr-2 rtl:ml-2" />
                Add New Reward
              </button>
              {/* Reward Add/Edit Modal */}
              <Transition appear show={modalOpen} as={Fragment}>
                <Dialog as="div" open={modalOpen} onClose={closeModal}>
                  <TransitionChild
                    as={Fragment}
                    enter="ease-out duration-300"
                    enterFrom="opacity-0"
                    enterTo="opacity-100"
                    leave="ease-in duration-200"
                    leaveFrom="opacity-100"
                    leaveTo="opacity-0"
                  >
                    <div className="fixed inset-0 bg-black/60" />
                  </TransitionChild>
                  <div className="fixed inset-0 bg-[black]/60 z-[999]">
                    <div className="flex items-center justify-center min-h-screen px-4">
                      <TransitionChild
                        as={Fragment}
                        enter="ease-out duration-300"
                        enterFrom="opacity-0 scale-95"
                        enterTo="opacity-100 scale-100"
                        leave="ease-in duration-200"
                        leaveFrom="opacity-100 scale-100"
                        leaveTo="opacity-0 scale-95"
                      >
                        <DialogPanel className="panel border-0 p-0 rounded-lg overflow-hidden  w-full max-w-xl my-8 text-black dark:text-white-dark">
                          <RewardForm
                            isEditMode={isEditMode}
                            rewardToEdit={rewardToEdit}
                            onClose={closeModal}
                            onSubmit={isEditMode ? handleUpdateReward : handleAddReward}
                          />
                        </DialogPanel>
                      </TransitionChild>
                    </div>
                  </div>
                </Dialog>
              </Transition>
            </div>
            <div className="dropdown">
              <Dropdown
                placement={`${isRtl ? 'bottom-start' : 'bottom-end'}`}
                button={
                  <>
                    <button type="button" className="btn btn-primary btn-sm m-1 flex gap-2">
                      {rewardCategory ? rewardCategory : "All Categories"}
                      <IconCaretDown className="w-5 h-5 ltr:mr-2 rtl:ml-2" />
                    </button>
                  </>
                }
              >
                <ul className="!min-w-[170px]">
                  <li>
                    <button type="button" onClick={() => handleCategoryChange('')}>
                      All Categories
                    </button>
                  </li>
                  <li>
                    <button type="button" onClick={() => handleCategoryChange('Showroom')}>
                      Showroom
                    </button>
                  </li>
                  <li>
                    <button type="button" onClick={() => handleCategoryChange('Driver')}>
                      Driver
                    </button>
                  </li>
                  <li>
                    <button type="button" onClick={() => handleCategoryChange('Staff')}>
                      Staff
                    </button>
                  </li>
                  <li>
                    <button type="button" onClick={() => handleCategoryChange('ShowroomStaff')}>
                      Service Centre
                    </button>
                  </li>
                  <li>
                    <button type="button" onClick={() => handleCategoryChange('Executive')}>
                      Marketing Executive
                    </button>
                  </li>
                </ul>
              </Dropdown>
            </div>
          </div>
        </div>
        <div className="mb-5 mt-5">
          <ListToolbar lc={lc} placeholder="Search reward…" />
          {lc.pageRows.length === 0 ? (
            <div className="py-16 text-center text-white-dark">No rewards found.</div>
          ) : (
            <div className="grid gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 mb-4 mt-4">
              {lc.pageRows.map((reward: any) => (
                <RewardCard
                  key={reward._id}
                  reward={reward}
                  onEdit={() => openEditModal(reward)}
                  onDelete={() => handleDeleteReward(reward._id)}
                />
              ))}
            </div>
          )}
          <Pager {...lc.pager} sizes={[12, 24, 48, 96]} />
        </div>
      </div>
    </div>
  )
}

/** Reward picture; shows a gift placeholder when there is no picture or it cannot load. */
function RewardImage({ src, alt }: { src: string; alt: string }) {
  const [broken, setBroken] = useState(!src);
  useEffect(() => setBroken(!src), [src]);
  return (
    <div className="relative h-48 bg-gradient-to-br from-[#f4f6fb] to-[#e9edf7] dark:from-[#1b2e4b] dark:to-[#0e1726] flex items-center justify-center overflow-hidden">
      {broken ? (
        <div className="flex flex-col items-center gap-2 text-[#9aa3b8]">
          <svg viewBox="0 0 24 24" className="w-14 h-14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="8" width="18" height="4" rx="1" />
            <path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
            <path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5" />
          </svg>
          <span className="text-xs">No picture</span>
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          className="max-h-full max-w-full object-contain p-4 transition-transform duration-300 group-hover:scale-105"
          onError={(e) => {
            const el = e.currentTarget;
            // the app tries the other image server once first; give up only when that also fails
            if (el.dataset.fallbackTo && el.dataset.fallbackTo === el.src && !el.dataset.retried) {
              el.dataset.retried = '1';
              return;
            }
            setBroken(true);
          }}
        />
      )}
    </div>
  );
}

function RewardCard({ reward, onEdit, onDelete }: { reward: any; onEdit: () => void; onDelete: () => void }) {
  const stock = Number(reward.stock || 0);
  const redeemed = Number(reward.TotalRedeem || 0);
  const forLabel = (REWAR_CATEGORYS as Record<string, string>)[reward.rewardFor] || reward.rewardFor || 'All';
  const stockClass = stock <= 0 ? 'bg-danger/10 text-danger' : stock <= 3 ? 'bg-warning/10 text-warning' : 'bg-success/10 text-success';
  return (
    <div className="group flex flex-col bg-white dark:bg-[#191e3a] rounded-2xl border border-[#e0e6ed] dark:border-[#1b2e4b] overflow-hidden shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200">
      <div className="relative">
        <RewardImage src={reward.image ? getImageUrl(reward.image) : ''} alt={reward.name || 'Reward'} />
        <span className="absolute top-3 left-3 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/90 dark:bg-black/50 text-primary shadow-sm">
          {forLabel}
        </span>
        <span className={`absolute top-3 right-3 text-[11px] font-semibold px-2.5 py-1 rounded-full ${stockClass}`}>
          {stock <= 0 ? 'Out of stock' : `${stock} in stock`}
        </span>
      </div>
      <div className="flex flex-col flex-1 p-4">
        <h5 className="text-[15px] font-bold text-[#3b3f5c] dark:text-white-light leading-snug line-clamp-2" title={reward.name}>
          {reward.name || ''}
        </h5>
        {reward.description && reward.description !== reward.name && (
          <p className="text-white-dark text-xs mt-1 line-clamp-2" title={reward.description}>
            {reward.description}
          </p>
        )}
        <div className="mt-auto pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 bg-warning/10 text-warning font-bold text-sm px-3 py-1.5 rounded-lg whitespace-nowrap">
              <IconStar className="size-4" fill />
              {Number(reward.pointsRequired || 0).toLocaleString('en-IN')} pts
            </span>
            <span className="text-primary font-semibold text-sm whitespace-nowrap">
              &#8377;{Number(reward.price || 0).toLocaleString('en-IN')}
            </span>
          </div>
          <div className="flex items-center justify-between mt-3 pt-3 border-t border-[#e0e6ed] dark:border-[#1b2e4b]">
            <span className="text-xs text-white-dark">{redeemed} redeemed</span>
            <div className="flex items-center gap-1">
              <button type="button" title="Edit" onClick={onEdit} className="p-2 rounded-lg text-primary hover:bg-primary/10 transition-colors">
                <IconPencil className="w-4 h-4" />
              </button>
              <button type="button" title="Delete" onClick={onDelete} className="p-2 rounded-lg text-danger hover:bg-danger/10 transition-colors">
                <IconTrashLines className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default RewardsItem

